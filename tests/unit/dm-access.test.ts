import { describe, expect, it } from "vitest";
import { directMessageBlock } from "@/lib/dm-access";

const staff = { id: "staff", systemRole: "DEVELOPER" };
const admin = { id: "admin", systemRole: "ADMIN" };
const client = { id: "client", systemRole: "CLIENT" };
const teammate = { id: "teammate", systemRole: "DEVELOPER" };

describe("directMessageBlock", () => {
  it("refuses a client on either side", () => {
    expect(directMessageBlock(staff, client, true)).toBe("Clients can't be in a direct message");
    expect(directMessageBlock(client, staff, true)).toBe("Clients can't be in a direct message");
  });

  it("lets an admin message staff they do not share a project with", () => {
    expect(directMessageBlock(admin, teammate, false)).toBeNull();
  });

  it("lets staff message a project teammate", () => {
    expect(directMessageBlock(staff, teammate, true)).toBeNull();
  });

  it("refuses staff messaging someone outside their projects", () => {
    expect(directMessageBlock(staff, teammate, false)).toBe(
      "You can only message teammates from your projects",
    );
  });

  it("refuses an admin messaging a client", () => {
    expect(directMessageBlock(admin, client, false)).toBe("Clients can't be in a direct message");
  });
});
