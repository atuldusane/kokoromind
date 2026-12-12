-- Migration 0002: Update Level 1 workshop order (w01 = Let's Learn Oil Pastels, w02 = Emotions Monster)

UPDATE workshops
SET title = 'Let''s Learn Oil Pastels',
    summary = 'Holding, layering, blending, and colour mixing for little hands.',
    materials_list = '["Oil pastels","Thick drawing sheet","Tissue paper for blending"]'
WHERE id = 'w01';

UPDATE workshops
SET title = 'Emotions Monster',
    summary = 'Fuzzy monster craft to explore happy, sad, and calm feelings.',
    materials_list = '["Coloured paper","Pom-poms or cotton","Glue stick","Black sketch pen"]'
WHERE id = 'w02';
