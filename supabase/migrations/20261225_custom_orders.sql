-- Campus Crochet custom offers and public gallery.
-- Run once in Supabase SQL Editor before deploying the matching site code.
-- A custom offer uses a private product row only to join the existing order,
-- Razorpay capture, account tracking and confirmation-email pipeline.

alter table public.products add column if not exists private_custom boolean not null default false;

create table if not exists public.custom_offers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null unique references public.products(product_id),
  customer_email text not null check (customer_email = lower(customer_email)),
  name text not null,
  description text not null,
  timeline text not null,
  price_paise bigint not null check (price_paise between 100 and 10000000),
  status text not null default 'ready' check (status in ('ready','pending','paid','withdrawn')),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists custom_offers_customer_idx on public.custom_offers(customer_email, created_at desc);

alter table public.orders add column if not exists custom_offer_id uuid references public.custom_offers(id);
create unique index if not exists orders_one_active_custom_offer_idx
  on public.orders(custom_offer_id)
  where custom_offer_id is not null and payment_status in ('pending','captured');

create table if not exists public.custom_gallery (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid unique references public.custom_offers(id),
  title text not null,
  description text not null,
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array'),
  permission_confirmed boolean not null default false,
  published boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not published or (permission_confirmed and jsonb_array_length(images) between 1 and 8))
);
alter table public.custom_gallery add column if not exists revision integer not null default 1;
create index if not exists custom_gallery_published_idx on public.custom_gallery(published, created_at desc);

alter table public.custom_offers enable row level security;
alter table public.custom_gallery enable row level security;
revoke all on public.custom_offers, public.custom_gallery from public, anon, authenticated;
grant select, insert, update, delete on public.custom_offers, public.custom_gallery to service_role;

create or replace function public.shop_save_custom_offer(
  p_id uuid, p_expected integer, p_email text, p_name text,
  p_description text, p_timeline text, p_price_paise bigint
) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; pid uuid; current public.custom_offers%rowtype;
begin
  p_email := lower(trim(p_email));
  p_name := trim(p_name); p_description := trim(p_description); p_timeline := trim(p_timeline);
  if p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_email) > 254
    or length(p_name) not between 3 and 100 or length(p_description) not between 10 and 3000
    or length(p_timeline) not between 3 and 160 or p_price_paise not between 100 and 10000000 then
    raise exception 'Check the customer email, item details, timeline and price.';
  end if;
  if p_id is null then
    pid := gen_random_uuid();
    insert into public.products(product_id, slug, name, category, short_description,
      full_description, price, stock_quantity, processing_time_days,
      is_available, private_custom, details, display_colors)
    values(pid, 'private-custom-' || replace(pid::text, '-', ''), p_name, 'Custom',
      'Private custom order', p_description, p_price_paise / 100.0, null, 7,
      true, true, '[]'::jsonb, '[]'::jsonb);
    insert into public.custom_offers(product_id, customer_email, name, description, timeline, price_paise)
      values(pid, p_email, p_name, p_description, p_timeline, p_price_paise) returning id into saved_id;
    return saved_id;
  end if;
  select * into current from public.custom_offers where id = p_id for update;
  if not found then raise exception 'Custom offer not found.'; end if;
  if current.revision <> p_expected then raise exception 'This offer changed. Refresh before saving.'; end if;
  if current.status <> 'ready' or exists(
    select 1 from public.orders where custom_offer_id = p_id and payment_status in ('pending','captured')
  ) then raise exception 'This offer is in payment or already paid and cannot be edited.'; end if;
  update public.custom_offers set customer_email=p_email, name=p_name, description=p_description,
    timeline=p_timeline, price_paise=p_price_paise, revision=revision+1, updated_at=now()
    where id=p_id;
  update public.products set name=p_name, full_description=p_description,
    price=p_price_paise / 100.0, updated_at=now() where product_id=current.product_id;
  return p_id;
end $$;
revoke execute on function public.shop_save_custom_offer(uuid,integer,text,text,text,text,bigint) from public, anon, authenticated;
grant execute on function public.shop_save_custom_offer(uuid,integer,text,text,text,text,bigint) to service_role;

create or replace function public.shop_withdraw_custom_offer(p_id uuid, p_expected integer)
returns void language plpgsql security definer set search_path = '' as $$
declare current public.custom_offers%rowtype;
begin
  select * into current from public.custom_offers where id=p_id for update;
  if not found or current.revision <> p_expected then raise exception 'Offer changed. Refresh before withdrawing.'; end if;
  if current.status <> 'ready' or exists(
    select 1 from public.orders where custom_offer_id=p_id and payment_status in ('pending','captured')
  ) then raise exception 'An active or paid offer cannot be withdrawn.'; end if;
  update public.custom_offers set status='withdrawn', revision=revision+1, updated_at=now() where id=p_id;
  update public.products set is_available=false, updated_at=now() where product_id=current.product_id;
end $$;
revoke execute on function public.shop_withdraw_custom_offer(uuid,integer) from public, anon, authenticated;
grant execute on function public.shop_withdraw_custom_offer(uuid,integer) to service_role;

create or replace function public.shop_begin_custom_order(
  p_offer uuid, p_user uuid, p_key uuid, p_customer jsonb,
  p_fingerprint text, p_expected_paise bigint
) returns uuid language plpgsql security definer set search_path = '' as $$
declare offer_row public.custom_offers%rowtype; existing public.orders%rowtype; created_id uuid;
begin
  if (select mode from public.site_runtime where id=true) <> 'shop' then raise exception 'Checkout is closed.'; end if;
  select * into offer_row from public.custom_offers where id=p_offer for update;
  if not found then raise exception 'Custom offer not found.'; end if;
  if (select lower(email) from auth.users where id=p_user) is distinct from offer_row.customer_email
    or lower(p_customer->>'email') is distinct from offer_row.customer_email then
    raise exception 'This offer belongs to a different Google account.';
  end if;
  select * into existing from public.orders where custom_offer_id=p_offer
    and payment_status in ('pending','captured') for update;
  if found then
    if existing.user_id=p_user and existing.checkout_key=p_key
      and existing.checkout_fingerprint=p_fingerprint then return existing.order_id; end if;
    raise exception 'This custom offer already has a payment attempt. Check its status first.';
  end if;
  if offer_row.status <> 'ready' then raise exception 'This custom offer is no longer available.'; end if;
  if offer_row.price_paise <> p_expected_paise then raise exception 'The custom price changed. Refresh before paying.'; end if;
  if exists (
    select 1 from public.orders where user_id=p_user and checkout_key=p_key
  ) then raise exception 'This checkout reference belongs to another order.'; end if;
  created_id := public.shop_create_order(p_user,
    jsonb_build_array(jsonb_build_object('productId', offer_row.product_id, 'quantity', 1, 'color', 'Default')),
    p_key, p_customer, p_fingerprint, p_expected_paise);
  update public.orders set custom_offer_id=p_offer where order_id=created_id;
  update public.custom_offers set status='pending', updated_at=now() where id=p_offer;
  return created_id;
end $$;
revoke execute on function public.shop_begin_custom_order(uuid,uuid,uuid,jsonb,text,bigint) from public, anon, authenticated;
grant execute on function public.shop_begin_custom_order(uuid,uuid,uuid,jsonb,text,bigint) to service_role;

create or replace function public.shop_custom_offer_order_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare pid uuid;
begin
  if new.custom_offer_id is null or new.payment_status = old.payment_status then return new; end if;
  select product_id into pid from public.custom_offers where id=new.custom_offer_id;
  if new.payment_status='captured' then
    update public.custom_offers set status='paid', updated_at=now() where id=new.custom_offer_id;
    update public.products set is_available=false, updated_at=now() where product_id=pid;
  elsif new.payment_status='failed' then
    update public.custom_offers set status='ready', updated_at=now() where id=new.custom_offer_id;
  end if;
  return new;
end $$;
drop trigger if exists shop_custom_offer_order_changed on public.orders;
create trigger shop_custom_offer_order_changed after update of payment_status on public.orders
  for each row execute function public.shop_custom_offer_order_changed();

create or replace function public.shop_capture_custom_payment(
  p_gateway text, p_payment text, p_amount bigint, p_currency text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare current public.orders%rowtype;
begin
  select * into current from public.orders where razorpay_order_id=p_gateway for update;
  if not found or current.custom_offer_id is null then raise exception 'Payment is not linked to a custom order.'; end if;
  if p_currency <> 'INR' or p_amount <> round(current.total_price * 100) then raise exception 'Payment amount does not match.'; end if;
  if current.payment_status='captured' then
    if current.razorpay_payment_id <> p_payment then raise exception 'Different payment already recorded.'; end if;
    return current.order_id;
  end if;
  if current.order_status='cancelled' or current.payment_status <> 'pending' then
    raise exception 'Payment arrived after cancellation. Contact support for reconciliation.';
  end if;
  update public.orders set payment_status='captured', payment_method='razorpay',
    razorpay_payment_id=p_payment, order_status='payment_received', updated_at=now(), version=version+1
    where order_id=current.order_id;
  update public.order_items set item_status='payment_received' where order_id=current.order_id;
  insert into public.order_events(order_id,status,note)
    values(current.order_id,'payment_received','Custom order payment captured.');
  return current.order_id;
end $$;
revoke execute on function public.shop_capture_custom_payment(text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.shop_capture_custom_payment(text,text,bigint,text) to service_role;

-- Keep the established notification queue and ordinary shop capture path.
create or replace function public.shop_capture_payment(
  p_gateway text, p_payment text, p_amount bigint, p_currency text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare paid_id uuid; recipient_email text; direct_buy boolean; was_pending boolean;
  saved_cart_items jsonb; cart_user uuid; offer_id uuid;
begin
  select custom_offer_id into offer_id from public.orders where razorpay_order_id=p_gateway;
  if offer_id is not null then
    paid_id := public.shop_capture_custom_payment(p_gateway,p_payment,p_amount,p_currency);
  else
    select (customer_snapshot->>'directBuy')::boolean, user_id, payment_status='pending'
      into direct_buy, cart_user, was_pending from public.orders where razorpay_order_id=p_gateway for update;
    if direct_buy and was_pending then
      select items into saved_cart_items from public.carts where user_id=cart_user for update;
    end if;
    paid_id := public.cc_capture_payment(p_gateway,p_payment,p_amount,p_currency);
    if direct_buy and was_pending and saved_cart_items is not null then
      update public.carts set items=saved_cart_items, version=version+1, updated_at=now() where user_id=cart_user;
    end if;
  end if;
  select customer_snapshot->>'email' into recipient_email from public.orders where order_id=paid_id;
  begin
    if recipient_email is null or recipient_email='' then raise exception 'Registered email missing from order'; end if;
    insert into public.notification_jobs(event_key,kind,recipient,payload)
      values('order_confirmation/' || paid_id,'order_confirmation',recipient_email,
        public.shop_order_email_payload(paid_id)) on conflict do nothing;
  exception when others then
    update public.orders set email_queue_error=left(sqlerrm,500) where order_id=paid_id;
  end;
  return paid_id;
end $$;
revoke execute on function public.shop_capture_payment(text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.shop_capture_payment(text,text,bigint,text) to service_role;

-- Include the agreed custom making time in the existing order email payload.
create or replace function public.shop_order_email_payload(p_order uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', coalesce(o.receipt_number,o.order_id::text),
    'registeredEmail', o.customer_snapshot->>'email',
    'name', o.customer_snapshot->>'name',
    'address', case when o.delivery_choice='Others' then
      concat_ws(', ',o.delivery_address,o.delivery_pin) else 'Aditya Surampalem' end,
    'subtotalPaise',coalesce(o.subtotal_paise,round(o.total_price*100)::bigint),
    'deliveryPaise',o.delivery_paise,
    'totalPaise',round(o.total_price*100)::bigint,
    'customTimeline',case when o.custom_offer_id is not null then o.customer_snapshot->>'customTimeline' else null end,
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'name',coalesce(oi.product_name_at_purchase,p.name,'Handmade piece'),
      'quantity',oi.quantity,'price',oi.price_at_purchase
    ) order by oi.order_item_id)
      from public.order_items oi left join public.products p on p.product_id=oi.product_id
      where oi.order_id=o.order_id),'[]'::jsonb)
  ) from public.orders o where o.order_id=p_order;
$$;
revoke execute on function public.shop_order_email_payload(uuid) from public, anon, authenticated;
grant execute on function public.shop_order_email_payload(uuid) to service_role;
