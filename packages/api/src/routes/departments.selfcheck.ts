import assert from "node:assert/strict";

process.env.INTERNAL_API_SECRET = "selfcheck-secret";

type Middleware = (req: any, res: any, next: () => void) => void;

function routeLayer(router: any, path: string) {
  const layer = router.stack.find((item: any) => item.route?.path === path);
  assert.ok(layer, `missing route ${path}`);
  return layer;
}

async function runHandler(handler: (req: any, res: any) => Promise<void>, req: any) {
  let statusCode = 0;
  let body: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(value: unknown) {
      body = value;
      return res;
    },
  };
  await handler(req, res as any);
  return { statusCode, body };
}

function runMiddleware(middleware: Middleware, role: string) {
  let statusCode = 0;
  let nextCalled = false;
  const req: any = {
    headers: {
      "x-internal-secret": "selfcheck-secret",
      "x-user-id":          "user-1",
      "x-user-role":        role,
      "x-user-name":        "Self Check",
      "x-user-email":       "selfcheck@example.test",
    },
    ip:     "127.0.0.1",
    method: "GET",
    path:   "/",
  };
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(_body: unknown) {
      return res;
    },
  };
  middleware(req, res as any, () => { nextCalled = true; });
  return { nextCalled, statusCode, userRole: req.user?.role };
}

async function main() {
  const { departmentsRouter } = await import("./departments");

  const meLayer = routeLayer(departmentsRouter, "/me");
  assert.equal(meLayer.route.stack.length, 1);

  for (const path of ["/", "/stats", "/orgtree", "/:id/stats"]) {
    const layer = routeLayer(departmentsRouter, path);
    assert.equal(layer.route.stack.length, 2);
    const gate = layer.route.stack[0].handle as Middleware;

    assert.deepEqual(runMiddleware(gate, "USER"), {
      nextCalled: false,
      statusCode: 403,
      userRole:   "USER",
    });
    assert.deepEqual(runMiddleware(gate, "IT"), {
      nextCalled: true,
      statusCode: 0,
      userRole:   "IT",
    });
    assert.deepEqual(runMiddleware(gate, "DEPT_ADMIN"), {
      nextCalled: true,
      statusCode: 0,
      userRole:   "DEPT_ADMIN",
    });
    assert.deepEqual(runMiddleware(gate, "ADMIN"), {
      nextCalled: true,
      statusCode: 0,
      userRole:   "ADMIN",
    });
  }

  const removeAgentLayer = routeLayer(departmentsRouter, "/:id/agents/:userId");
  const removeHandler = removeAgentLayer.route.stack[1].handle as (req: any, res: any) => Promise<void>;
  const invalidRemove = await runHandler(removeHandler, {
    params: { id: "dept-1", userId: "not-a-cuid" },
    user:   { role: "ADMIN", departmentId: "dept-1" },
  });
  assert.equal(invalidRemove.statusCode, 400);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
