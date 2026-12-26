import assert from "node:assert/strict";
import test from "node:test";
import { deliveryChargePaise, verifyDeliveryQuote } from "../lib/delivery-policy";

test("delivery is ₹30 through ₹750, including Aditya", () => {
  assert.equal(deliveryChargePaise(29900, false), 3000);
  assert.equal(deliveryChargePaise(75000, false), 3000);
  assert.equal(deliveryChargePaise(75001, false), 0);
});

test("home delivery uses the same cart subtotal threshold", () => {
  assert.equal(deliveryChargePaise(29900, true), 3000);
  assert.equal(deliveryChargePaise(75000, true), 3000);
  assert.equal(deliveryChargePaise(75001, true), 0);
});

test("the server rejects a database quote that does not follow the current policy", () => {
  const quote = { subtotalPaise: 49900, postagePaise: 0, deliveryPaise: 3000, totalPaise: 52900 };
  assert.deepEqual(verifyDeliveryQuote(quote, true), quote);
  assert.throws(() => verifyDeliveryQuote({ ...quote, deliveryPaise: 6900, totalPaise: 56800 }, true), /delivery setup/i);
  assert.throws(() => verifyDeliveryQuote({ ...quote, postagePaise: 5400 }, true), /delivery setup/i);
  assert.throws(() => verifyDeliveryQuote({ ...quote, totalPaise: 56800 }, true), /delivery setup/i);
});
