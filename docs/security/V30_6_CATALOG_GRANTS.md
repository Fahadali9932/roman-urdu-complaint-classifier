# V30.6 catalog grant verification

Staging snapshot now includes effective anon/authenticated relation privileges and explicit column ACLs across 39 application tables/views. The existing comparator performs exact equality for these fields, in addition to 74 routine signatures and grants and 57 policy metadata records. No user records, token values, secrets or evidence content are captured. Missing or excess grants now fail CI, rather than allowing an incomplete schema comparison to pass. The snapshot is not full policy-expression or raw-content privacy proof.
