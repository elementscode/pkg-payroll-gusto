import { AuthError, ForbiddenError, Request, Response, test, equal, session } from "@elements/app";
import * as payroll from "@elements/payroll";
import { PayrollAction } from "@elements/payroll/models";
import load from "@elements/payroll/pages/payroll";
import { provider as gusto } from "./index";

/*
 * The README's Setup example, compiled and run. The example imports
 * `@elements/auth`, which this package does not install, so `auth` here is a
 * stand-in with the one function the example calls. `roles` holds the roles
 * of the user the test signed in.
 */
let roles: string[] = [];

const auth = {
  /* As auth.requireRoles: AuthError for nobody, ForbiddenError for a user who lacks one of the roles. */
  requireRoles(needed: string[]): void {
    if (!session.isLoggedIn()) {
      throw new AuthError();
    }

    if (!needed.every((role) => roles.includes(role))) {
      throw new ForbiddenError();
    }
  },
};

/* The call of the README's Setup section, as it is written there. */
function setUp(): void {
  payroll.configure({}, {
    providers: [gusto],
    authorize: (action) => {
      switch (action) {
        case PayrollAction.Read:
        case PayrollAction.Import:
          auth.requireRoles(["finance"]);

          return true;

        default:
          return false;
      }
    },
  });
}

/** The name of the error class the call throws, or "" when it throws nothing. */
async function thrown(call: () => unknown): Promise<string> {
  try {
    await call();
  } catch (error) {
    return error instanceof AuthError ? "AuthError" : error instanceof ForbiddenError ? "ForbiddenError" : "Error";
  }

  return "";
}

const REQ = { query: {} } as Request;
const RES = {} as Response;

test("the readme's authorize example", () => {
  test("refuses nobody, refuses a signed-in user with no role, and allows a user with the finance role", async () => {
    setUp();
    roles = [];

    equal(await thrown(() => load(REQ, RES)), "AuthError");

    session.login("00000000-0000-4000-8000-0000000000aa");

    equal(await thrown(() => load(REQ, RES)), "ForbiddenError");

    roles = ["staff"];

    equal(await thrown(() => load(REQ, RES)), "ForbiddenError");

    roles = ["finance"];

    equal(await thrown(() => load(REQ, RES)), "");
  });
});
