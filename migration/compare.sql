set time zone 'UTC';
select sum(n),md5(string_agg(t||':'||n||':'||digest,',' order by t collate "C")) from (
select 'app_settings' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.app_settings x) a
union all
select 'children' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.children x) a
union all
select 'feedback' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.feedback x) a
union all
select 'leads' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.leads x) a
union all
select 'oge_diagnostics' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.oge_diagnostics x) a
union all
select 'parents' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.parents x) a
union all
select 'privacy_events' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.privacy_events x) a
union all
select 'tasks' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.tasks x) a
union all
select 'topic_sessions' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.topic_sessions x) a
union all
select 'tutor_plan_items' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.tutor_plan_items x) a
union all
select 'tutor_student_settings' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.tutor_student_settings x) a
union all
select 'tutors' t,count(*) n, md5(coalesce(string_agg(h,'' order by h collate "C"),'')) digest from (select md5(to_jsonb(x)::text) h from public.tutors x) a
) b;
