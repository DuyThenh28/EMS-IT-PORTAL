import assert from "node:assert/strict";
import { classifyDeliveryError, deliveryKey, hashEmail, maskEmail } from "./email-delivery-log";

assert.equal(maskEmail("User.Name@Example.COM"), "us*******@example.com");
assert.equal(maskEmail("a@example.com"), "a*@example.com");
assert.equal(maskEmail("not-an-email"), "***");

assert.equal(hashEmail("User.Name@Example.COM"), hashEmail(" user.name@example.com "));
assert.notEqual(hashEmail("a@example.com"), hashEmail("b@example.com"));

assert.deepEqual(classifyDeliveryError(new Error("Power Automate flow responded with 503")), {
  status: "FAILED",
  statusCode: 503,
  message: "Power Automate flow responded with 503",
});
assert.equal(classifyDeliveryError(new Error("Power Automate request timed out after 15000ms")).status, "TIMEOUT");
assert.equal(classifyDeliveryError(new Error("Power Automate request timeout")).status, "TIMEOUT");

assert.equal(deliveryKey({
  idempotencyKey: " fixed-key ",
  type: "GENERIC_NOTIFICATION",
  to: "a@example.com",
  subject: "Subject",
}), "fixed-key");

assert.match(deliveryKey({
  type: "GENERIC_NOTIFICATION",
  to: "a@example.com",
  subject: "Subject",
}), /^auto:GENERIC_NOTIFICATION:/);
