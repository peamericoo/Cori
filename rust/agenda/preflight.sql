-- Run read-only with the same visibility as the migration. Emit no names, notes or IDs.
COPY (
  SELECT dense_rank() OVER (ORDER BY s.psychologist_id) AS provider_group,
         (extract(epoch FROM s.scheduled_start_at)*1000000)::bigint AS start_us,
         (extract(epoch FROM s.scheduled_end_at)*1000000)::bigint AS end_us, s.status,
         p.id IS NOT NULL AND d.id IS NOT NULL AS links_ok
  FROM sessions s
  LEFT JOIN patients p ON p.id=s.patient_id AND p.tenant_id=s.tenant_id
  LEFT JOIN psychologists d ON d.id=s.psychologist_id AND d.tenant_id=s.tenant_id
  ORDER BY s.psychologist_id,s.scheduled_start_at,s.id
) TO STDOUT;
