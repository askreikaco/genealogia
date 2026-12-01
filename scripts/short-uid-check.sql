-- Dry run, reports only (changes nothing): families whose 12-character short uid is shared with another family.
-- Run by hand against a copy or a read-only role:  psql "$DATABASE_URL" -f scripts/short-uid-check.sql
-- An empty result means every permanent address (#/t/<short uid>) names exactly one family.
select left(replace(uid::text, '-', ''), 12) as short_uid, count(*) as families, array_agg(id order by id) as ids
from families
group by 1
having count(*) > 1
order by 2 desc;
