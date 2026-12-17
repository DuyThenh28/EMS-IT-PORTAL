import assert from "node:assert/strict";
import { canonicalEmail, createJourneySchema, createRequestSchema, createUserSchema, isValidAllowedDomain, normalizeAllowedDomains, publicRequestSchema, updateArticleSchema } from "./schemas";

assert.equal(createRequestSchema.safeParse({
  title: "   ",
  description: "details",
  category: "HARDWARE",
  priority: "MEDIUM",
}).success, false);

const publicParsed = publicRequestSchema.parse({
  email: "  USER@COTECCONS.VN ",
  title: "  Need help  ",
  description: "  Laptop issue  ",
});
assert.equal(publicParsed.email, "user@coteccons.vn");
assert.equal(publicParsed.title, "Need help");
assert.equal(publicParsed.description, "Laptop issue");
assert.equal(publicRequestSchema.parse({
  email: "User+retry@coteccons.vn",
  title: "Need help",
  description: "Laptop issue",
}).email, "user+retry@coteccons.vn");
assert.throws(() => canonicalEmail("bad@@coteccons.vn"), /Email không hợp lệ/);
assert.throws(() => canonicalEmail("missing-domain@"), /Email không hợp lệ/);

assert.equal(publicRequestSchema.safeParse({
  email: "user@coteccons.vn",
  title: "Need help",
  description: "Laptop issue",
  role: "ADMIN",
}).success, false);

assert.equal(publicRequestSchema.safeParse({
  email: "user@coteccons.vn",
  title: "Need help",
  description: "Laptop issue",
  phone: "<script>",
}).success, false);

assert.equal(publicRequestSchema.parse({
  email: "user@coteccons.vn",
  title: "Need help",
  description: "Laptop issue",
  phone: "   ",
}).phone, undefined);

assert.equal(createRequestSchema.safeParse({
  title: "Need help",
  description: "Laptop issue",
  category: "HARDWARE",
  priority: "MEDIUM",
  formData: { bad: Number.POSITIVE_INFINITY },
}).success, false);

assert.equal(createJourneySchema.safeParse({
  type: "ONBOARDING",
  employeeName: "Nguyen Van A",
  startDate: "not-a-date",
  steps: [{ title: "Laptop", order: 0 }],
}).success, false);

assert.deepEqual(normalizeAllowedDomains(" @Example.COM. , ,, unicons.vn "), ["example.com", "unicons.vn"]);
assert.deepEqual(normalizeAllowedDomains(",, @. , "), []);
assert.equal(isValidAllowedDomain("coteccons.vn"), true);
assert.equal(isValidAllowedDomain("vn"), false);
assert.equal(isValidAllowedDomain("-bad.coteccons.vn"), false);
assert.deepEqual(createUserSchema.parse({
  email: "  ADMIN@Example.COM ",
  role: "ADMIN",
  name: " Alice ",
}), { email: "admin@example.com", role: "ADMIN", name: "Alice" });
assert.equal(createUserSchema.safeParse({
  email: "admin@example.com",
  role: "ADMIN",
  isSuperAdmin: true,
}).success, false);
assert.equal(updateArticleSchema.safeParse({
  isPublished: true,
}).success, false);
assert.equal(updateArticleSchema.safeParse({
  isPublished: true,
  updatedAt: "2026-07-09T10:00:00.000Z",
}).success, true);
assert.equal(createJourneySchema.safeParse({
  type: "ONBOARDING",
  employeeName: "Nguyen Van A",
  startDate: "2026-02-30",
  steps: [{ title: "Laptop", order: 0 }],
}).success, false);
