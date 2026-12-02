-- Synthetic customers only. Each covers an eligibility case used by the
-- simulation scenarios (CLAUDE.md section 8). Real tester IDs are added at
-- live time by scripts/seed-testers.js from TESTER_WA_IDS / TESTER_PSIDS.

INSERT INTO customers (channel, user_id, name, language, consent_service_feedback, last_surveyed_at, open_complaint, fraud_case, vulnerable) VALUES
  ('whatsapp',  '23050000001',   'Asha Test',      'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- happy path
  ('whatsapp',  '23050000002',   'Bruno Test',     'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- detractor
  ('whatsapp',  '23050000003',   'Chloe Test',     'FR', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- typed answers, French
  ('whatsapp',  '23050000004',   'Devi Test',      'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- low confidence
  ('whatsapp',  '23050000005',   'Eric Test',      'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- escalation
  ('whatsapp',  '23050000006',   'Fatima Test',    'EN', FALSE, NULL,                     FALSE, FALSE, FALSE), -- no consent
  ('whatsapp',  '23050000007',   'Gopal Test',     'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- duplicate delivery
  ('whatsapp',  '23050000008',   'Hana Test',      'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- outside 24h window
  ('whatsapp',  '23050000009',   'Ivan Test',      'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- Qualtrics session expired
  ('whatsapp',  '23050000010',   'Jade Test',      'EN', TRUE,  now() - interval '5 days', FALSE, FALSE, FALSE), -- surveyed recently
  ('whatsapp',  '23050000011',   'Karim Test',     'EN', TRUE,  NULL,                     TRUE,  FALSE, FALSE), -- open complaint
  ('whatsapp',  '23050000012',   'Lina Test',      'EN', TRUE,  NULL,                     FALSE, TRUE,  FALSE), -- fraud case
  ('whatsapp',  '23050000013',   'Marc Test',      'EN', TRUE,  NULL,                     FALSE, FALSE, TRUE),  -- vulnerable
  ('messenger', 'PSID_TEST_0001','Nadia Test',     'EN', TRUE,  NULL,                     FALSE, FALSE, FALSE), -- Messenger happy path
  ('messenger', 'PSID_TEST_0002','Omar Test',      'FR', TRUE,  NULL,                     FALSE, FALSE, FALSE);
