-- Run in Supabase SQL Editor before deploying the matching website code.
-- ₹30 delivery at subtotal <= ₹750; free when subtotal > ₹750.
create or replace function public.shop_quote_delivery(p_items jsonb, p_pin text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item jsonb; product public.products%rowtype;
  subtotal bigint := 0; line_qty integer; sale_active boolean := false;
  delivery bigint;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1
    or jsonb_array_length(p_items) > 20 then raise exception 'Invalid bag.'; end if;
  if p_pin is not null and p_pin !~ '^[1-9][0-9]{5}$' then
    raise exception 'Please enter a valid six-digit delivery PIN.';
  end if;
  select coalesce(sale_ends_at > now(), false) into sale_active
    from public.site_runtime where id = true;
  for item in select value from jsonb_array_elements(p_items) loop
    if coalesce(item->>'quantity', '') !~ '^[0-9]+$' then raise exception 'Invalid quantity.'; end if;
    line_qty := (item->>'quantity')::integer;
    if line_qty < 1 or line_qty > 10 then raise exception 'Invalid quantity.'; end if;
    select * into product from public.products where product_id = (item->>'productId')::uuid;
    if not found or product.is_available is not true then raise exception 'An item is unavailable.'; end if;
    subtotal := subtotal + round((case when sale_active then
      coalesce(product.discount_price, product.price) else product.price end) * line_qty * 100)::bigint;
  end loop;
  delivery := case when subtotal > 75000 then 0 else 3000 end;
  return jsonb_build_object('subtotalPaise', subtotal, 'postagePaise', 0,
    'deliveryPaise', delivery, 'totalPaise', subtotal + delivery,
    'weightGrams', 0, 'slabGrams', null, 'originPin', '533001');
end $$;
revoke execute on function public.shop_quote_delivery(jsonb,text) from public, anon, authenticated;
grant execute on function public.shop_quote_delivery(jsonb,text) to service_role;

-- Private offers also use shop_create_order, so pass the amount including delivery.
create or replace function public.shop_begin_custom_order(
  p_offer uuid, p_user uuid, p_key uuid, p_customer jsonb,
  p_fingerprint text, p_expected_paise bigint
) returns uuid language plpgsql security definer set search_path = '' as $$
declare offer_row public.custom_offers%rowtype; existing public.orders%rowtype; created_id uuid;
  delivery bigint;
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
  if exists (select 1 from public.orders where user_id=p_user and checkout_key=p_key)
    then raise exception 'This checkout reference belongs to another order.'; end if;
  delivery := case when offer_row.price_paise > 75000 then 0 else 3000 end;
  created_id := public.shop_create_order(p_user,
    jsonb_build_array(jsonb_build_object('productId', offer_row.product_id, 'quantity', 1, 'color', 'Default')),
    p_key, p_customer, p_fingerprint, offer_row.price_paise + delivery);
  update public.orders set custom_offer_id=p_offer where order_id=created_id;
  update public.custom_offers set status='pending', updated_at=now() where id=p_offer;
  return created_id;
end $$;
revoke execute on function public.shop_begin_custom_order(uuid,uuid,uuid,jsonb,text,bigint) from public, anon, authenticated;
grant execute on function public.shop_begin_custom_order(uuid,uuid,uuid,jsonb,text,bigint) to service_role;
