import assert from "node:assert/strict";
import { parseTrustProxy } from "./trust-proxy";

assert.equal(parseTrustProxy(undefined), 1);
assert.equal(parseTrustProxy(" 2 "), 2);
assert.equal(parseTrustProxy("true"), true);
assert.equal(parseTrustProxy("FALSE"), false);
assert.equal(parseTrustProxy("loopback, linklocal, uniquelocal"), "loopback, linklocal, uniquelocal");
