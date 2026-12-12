-- Migration 0001: Initial schema for Kokoromind course platform

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  password_hash TEXT,
  flagged_review INTEGER NOT NULL DEFAULT 0,
  flag_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS packs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  price_inr_paise INTEGER NOT NULL,
  was_inr_paise INTEGER NOT NULL,
  workshop_count INTEGER NOT NULL,
  access_months INTEGER NOT NULL DEFAULT 12,
  sort_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workshops (
  id TEXT PRIMARY KEY,
  course_level TEXT NOT NULL DEFAULT 'Level 1',
  session_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  youtube_video_id TEXT NOT NULL,
  materials_list TEXT NOT NULL,
  worksheet_r2_key TEXT,
  takeaway_r2_key TEXT,
  materials_r2_key TEXT
);

CREATE TABLE IF NOT EXISTS pack_workshops (
  pack_id TEXT NOT NULL REFERENCES packs(id) ON DELETE CASCADE,
  workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  PRIMARY KEY (pack_id, workshop_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  pack_id TEXT NOT NULL REFERENCES packs(id),
  upgrade_from_pack_id TEXT,
  razorpay_order_id TEXT NOT NULL UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created',
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pack_id TEXT NOT NULL REFERENCES packs(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  starts_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  UNIQUE (user_id, pack_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_fingerprint TEXT NOT NULL,
  device_label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  revoke_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON sessions(user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id),
  user_id TEXT REFERENCES users(id),
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_id TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed course packs (INR paise)
INSERT INTO packs (id, title, price_inr_paise, was_inr_paise, workshop_count, access_months, sort_order)
VALUES
  ('starter', 'Starter Pack', 9900, 29900, 2, 12, 1),
  ('explorer', 'Explorer Pack', 17900, 49900, 4, 12, 2),
  ('full', 'Full Bundle', 49900, 150000, 12, 12, 3)
ON CONFLICT(id) DO UPDATE SET
  title = excluded.title,
  price_inr_paise = excluded.price_inr_paise,
  was_inr_paise = excluded.was_inr_paise,
  workshop_count = excluded.workshop_count,
  access_months = excluded.access_months,
  sort_order = excluded.sort_order;

-- Seed Level 1 sessions (placeholder unlisted YouTube IDs to be replaced with your final studio IDs)
INSERT INTO workshops (id, course_level, session_number, title, summary, youtube_video_id, materials_list, worksheet_r2_key, takeaway_r2_key, materials_r2_key)
VALUES
  ('intro', 'Level 1', 0, 'Introduction for Parents & Kids', 'How to set up a calm, screen-free creative table in 5 minutes.', '5gI3PZY1ZVE', '["Plain drawing paper","Crayons or oil pastels","Child-safe scissors","Glue stick"]', 'level1/intro-worksheet.pdf', 'level1/intro-takeaway.pdf', 'level1/intro-materials.pdf'),
  ('w01', 'Level 1', 1, 'Emotions Monster', 'Fuzzy monster craft to explore happy, sad, and calm feelings.', '5gI3PZY1ZVE', '["Coloured paper","Pom-poms or cotton","Glue stick","Black sketch pen"]', 'level1/w01-worksheet.pdf', 'level1/w01-takeaway.pdf', 'level1/w01-materials.pdf'),
  ('w02', 'Level 1', 2, 'Let''s Learn Oil Pastels', 'Holding, layering, blending, and colour mixing for little hands.', '5gI3PZY1ZVE', '["Oil pastels","Thick drawing sheet","Tissue paper for blending"]', 'level1/w02-worksheet.pdf', 'level1/w02-takeaway.pdf', 'level1/w02-materials.pdf'),
  ('w03', 'Level 1', 3, 'How to Draw Eyes', 'Explore how tiny line shifts change expression and mood.', '5gI3PZY1ZVE', '["Pencil","Eraser","Drawing paper","Black marker"]', 'level1/w03-worksheet.pdf', 'level1/w03-takeaway.pdf', 'level1/w03-materials.pdf'),
  ('w04', 'Level 1', 4, 'Lavender Finger Painting', 'Rhythmic fingerprint blooms to build fine motor control.', '5gI3PZY1ZVE', '["Poster or finger paints","Drawing paper","Bowl of water & cloth"]', 'level1/w04-worksheet.pdf', 'level1/w04-takeaway.pdf', 'level1/w04-materials.pdf'),
  ('w05', 'Level 1', 5, 'Leaf Insects', 'Collect fallen leaves and turn them into imaginative creatures.', '5gI3PZY1ZVE', '["Fallen leaves","Plain paper","Glue","Black pen or crayons"]', 'level1/w05-worksheet.pdf', 'level1/w05-takeaway.pdf', 'level1/w05-materials.pdf'),
  ('w06', 'Level 1', 6, 'Leaf Stamping Butterfly', 'Paint real leaves and press symmetrical butterfly wings.', '5gI3PZY1ZVE', '["2–3 broad leaves","Washable paint","Brush","Drawing sheet"]', 'level1/w06-worksheet.pdf', 'level1/w06-takeaway.pdf', 'level1/w06-materials.pdf'),
  ('w07', 'Level 1', 7, 'Origami Dog and Cat', 'Step-by-step folding that builds spatial sequencing.', '5gI3PZY1ZVE', '["2 square origami sheets","Crayons or sketch pen"]', 'level1/w07-worksheet.pdf', 'level1/w07-takeaway.pdf', 'level1/w07-materials.pdf'),
  ('w08', 'Level 1', 8, 'Paper Collage Craft', 'Tear, arrange, and glue paper scraps into original stories.', '5gI3PZY1ZVE', '["Old magazines or coloured scraps","Glue stick","Backing sheet"]', 'level1/w08-worksheet.pdf', 'level1/w08-takeaway.pdf', 'level1/w08-materials.pdf'),
  ('w09', 'Level 1', 9, 'Rain Umbrella Craft', 'Pleated paper umbrella and rainy-day background scene.', '5gI3PZY1ZVE', '["Coloured paper","Child-safe scissors","Glue","Blue & grey crayons"]', 'level1/w09-worksheet.pdf', 'level1/w09-takeaway.pdf', 'level1/w09-materials.pdf'),
  ('w10', 'Level 1', 10, 'Dabbing Tree Craft', 'Scrunched foil texture painting for playful tree canopies.', '5gI3PZY1ZVE', '["Small piece of kitchen foil","Green & brown paint","Drawing paper"]', 'level1/w10-worksheet.pdf', 'level1/w10-takeaway.pdf', 'level1/w10-materials.pdf'),
  ('w11', 'Level 1', 11, 'Origami Pencil Box', 'Fold a sturdy desktop organiser children can use daily.', '5gI3PZY1ZVE', '["A4 or square thick paper","Markers for decorating"]', 'level1/w11-worksheet.pdf', 'level1/w11-takeaway.pdf', 'level1/w11-materials.pdf'),
  ('w12', 'Level 1', 12, 'Paper Flower Garland', 'Cut, curl, and assemble a celebratory flower display.', '5gI3PZY1ZVE', '["Coloured paper strips","Glue stick","Child-safe scissors","String"]', 'level1/w12-worksheet.pdf', 'level1/w12-takeaway.pdf', 'level1/w12-materials.pdf')
ON CONFLICT(id) DO UPDATE SET
  title = excluded.title,
  summary = excluded.summary,
  materials_list = excluded.materials_list;

-- Map workshops to packs: Starter (intro + 2), Explorer (intro + 4), Full (intro + 12)
INSERT OR IGNORE INTO pack_workshops (pack_id, workshop_id) VALUES
  ('starter', 'intro'), ('starter', 'w01'), ('starter', 'w02'),
  ('explorer', 'intro'), ('explorer', 'w01'), ('explorer', 'w02'), ('explorer', 'w03'), ('explorer', 'w04'),
  ('full', 'intro'), ('full', 'w01'), ('full', 'w02'), ('full', 'w03'), ('full', 'w04'),
  ('full', 'w05'), ('full', 'w06'), ('full', 'w07'), ('full', 'w08'),
  ('full', 'w09'), ('full', 'w10'), ('full', 'w11'), ('full', 'w12');
