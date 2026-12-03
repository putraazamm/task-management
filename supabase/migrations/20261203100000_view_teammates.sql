-- Teammates may VIEW every task (to browse each other's boards, read-only).
-- Creating, editing, moving and deleting stay restricted exactly as before
-- (see 20261203090000_task_permissions.sql). Attachment reads follow task
-- visibility automatically.
drop policy "Admins see all tasks; teammates see tasks assigned to them" on public.tasks;

create policy "Team members can view all tasks"
  on public.tasks for select to authenticated
  using ((select private.is_member()));
