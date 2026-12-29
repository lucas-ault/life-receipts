import { TodoBoard } from "@/components/todo-board";
import type { TodoItem } from "@/components/todo-editor";
import { isRole } from "@/lib/access";
import { householdTodoUrl } from "@/lib/origin";
import { currentUser } from "@/lib/session";
import { paperIds, getSettings, listTodoNotes, listVisibleTodos, listUsers } from "@/lib/store";
import { dateKey } from "@/lib/time";
import { isTodoStatus } from "@/lib/todos";

export const metadata = { title: "To-dos" };

export default async function TodosPage() {
  const user = await currentUser();
  if (!user || !isRole(user.role)) return null;
  const settings = getSettings();
  const today = dateKey(new Date(), settings.timezone);
  const linked = user.role==="owner" ? paperIds() : new Set<number>();
  const names = new Map(listUsers().map((person) => [person.id, person.name]));
  const notes = listTodoNotes();
  const todos: TodoItem[] = listVisibleTodos(user).flatMap((todo) => {
    if (!isTodoStatus(todo.status)) return [];
    return [
      {
        id: todo.id,
        title: todo.title,
        description: todo.description,
        dueDate: todo.dueDate,
        status: todo.status,
        createdBy: todo.createdBy,
        daybook: linked.has(todo.id), authorName: linked.has(todo.id) ? "Daybook" : todo.createdBy ? (names.get(todo.createdBy) ?? "Removed") : "",
        notes: notes
          .filter((note) => note.todoId === todo.id)
          .map((note) => ({
            id: note.id,
            body: note.body,
            authorName: note.userId ? (names.get(note.userId) ?? "Removed") : "Removed",
            createdAt: note.createdAt,
          })),
      },
    ];
  });
  return (
    <>
      <h1 className="font-serif text-4xl tracking-tight">To-dos</h1>
      <p className="mt-3 max-w-xl text-muted">
        {user.role === "owner"
          ? "Open items stay on the slip past their due date. Pending items wait until you approve them. Each approved one prints as its own card after the next morning slip, unless you print it when you add it."
          : settings.memberTodosAutoPrint
            ? "Add a to-do here. You only see your own to-dos, and this one prints with the next morning slip."
            : "Add a to-do here. You only see your own to-dos. This one stays pending until the owner approves it."}
      </p>
      {user.role === "owner" ? <p className="mt-3 break-all font-mono text-sm text-muted">{householdTodoUrl()}</p> : null}
      <TodoBoard
        todos={todos}
        today={today}
        role={user.role}
        userId={user.id}
        canPrint={Boolean(settings.printerHost)}
        memberAutoPrint={settings.memberTodosAutoPrint}
      />
    </>
  );
}
