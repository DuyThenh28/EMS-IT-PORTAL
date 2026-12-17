import assert from "node:assert/strict";

process.env.INTERNAL_API_SECRET = "selfcheck-secret";

type Middleware = (req: any, res: any, next: () => void) => void;

function routeLayer(router: any, path: string, method: string) {
  const layer = router.stack.find((item: any) => item.route?.path === path && item.route.methods?.[method]);
  assert.ok(layer, `missing route ${method.toUpperCase()} ${path}`);
  return layer;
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
      "x-user-dept":        "dept-1",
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
  const { usersRouter } = await import("./users");

  const listGate = routeLayer(usersRouter, "/", "get").route.stack[0].handle as Middleware;
  assert.deepEqual(runMiddleware(listGate, "DEPT_ADMIN"), {
    nextCalled: true,
    statusCode: 0,
    userRole:   "DEPT_ADMIN",
  });
  assert.deepEqual(runMiddleware(listGate, "USER"), {
    nextCalled: false,
    statusCode: 403,
    userRole:   "USER",
  });

  for (const [path, method] of [["/", "post"], ["/:id", "patch"], ["/:id", "delete"]] as const) {
    const gate = routeLayer(usersRouter, path, method).route.stack[0].handle as Middleware;
    assert.deepEqual(runMiddleware(gate, "DEPT_ADMIN"), {
      nextCalled: false,
      statusCode: 403,
      userRole:   "DEPT_ADMIN",
    });
    assert.deepEqual(runMiddleware(gate, "ADMIN"), {
      nextCalled: true,
      statusCode: 0,
      userRole:   "ADMIN",
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
