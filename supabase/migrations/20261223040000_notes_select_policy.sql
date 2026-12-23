-- Creating a canvas failed: INSERT … RETURNING checks the new row against the
-- SELECT policy, and private.can_view_note(id) looks the row up again from a
-- snapshot taken before the insert, so it can't see it yet. Check the row's own
-- columns instead (same rule: owner, or shared with your department / admins).
drop policy "See your canvases and ones shared with you" on public.notes;
create policy "See your canvases and ones shared with you"
  on public.notes for select to authenticated
  using (
    company_id = (select private.my_company())
    and (
      owner_id = (select auth.uid())
      or (sharing <> 'private' and (department_id = (select private.my_department()) or (select private.is_admin())))
    )
  );
