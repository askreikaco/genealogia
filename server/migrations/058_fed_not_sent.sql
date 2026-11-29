-- Federation F1c (polish): a copy's change the home cannot take yet (a source, a person delete, a relation, a photo) is kept
-- in fed_outbox with status 'not_sent' and the reason in result_note; it is never sent. The managers' notice lists them.
alter table fed_outbox drop constraint if exists fed_outbox_status_check;
alter table fed_outbox add constraint fed_outbox_status_check check (status in ('queued', 'sent', 'accepted', 'rejected', 'not_sent'));
