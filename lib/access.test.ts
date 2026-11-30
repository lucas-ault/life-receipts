import { describe, expect, it } from "vitest";
import { canSeeTodo, initialTodoStatus, memberCanEditTodo, memberMayOpen } from "./access";

describe("access", () => {
  it("starts an owner to-do as new and a member's follows the auto-print setting", () => {
    expect(initialTodoStatus("owner", true)).toBe("new");
    expect(initialTodoStatus("owner", false)).toBe("new");
    expect(initialTodoStatus("member", true)).toBe("new");
    expect(initialTodoStatus("member", false)).toBe("pending");
  });

  it("lets members open notes and to-dos only", () => {
    expect(memberMayOpen("/todos")).toBe(true);
    expect(memberMayOpen("/todos/4")).toBe(true);
    expect(memberMayOpen("/notes")).toBe(true);
    expect(memberMayOpen("/")).toBe(false);
    expect(memberMayOpen("/printer")).toBe(false);
    expect(memberMayOpen("/users")).toBe(false);
  });

  it("shows every to-do to the owner and only the member's own to-dos to a member", () => {
    const own = { createdBy: 2, status: "pending" };
    const other = { createdBy: 3, status: "new" };
    expect(canSeeTodo("owner", own, 1)).toBe(true);
    expect(canSeeTodo("owner", other, 1)).toBe(true);
    expect(canSeeTodo("owner", { createdBy: 3, status: "done" }, 1)).toBe(true);
    expect(canSeeTodo("member", own, 2)).toBe(true);
    expect(canSeeTodo("member", { createdBy: 2, status: "in_progress" }, 2)).toBe(true);
    expect(canSeeTodo("member", { createdBy: 2, status: "done" }, 2)).toBe(true);
    expect(canSeeTodo("member", other, 2)).toBe(false);
    expect(canSeeTodo("member", { createdBy: null, status: "new" }, 2)).toBe(false);
    expect(memberCanEditTodo(own, 2)).toBe(true);
    expect(memberCanEditTodo({ createdBy: 2, status: "new" }, 2)).toBe(true);
    expect(memberCanEditTodo({ createdBy: 2, status: "done" }, 2)).toBe(true);
    expect(memberCanEditTodo(other, 2)).toBe(false);
    expect(memberCanEditTodo({ createdBy: null, status: "pending" }, 2)).toBe(false);
  });
});
