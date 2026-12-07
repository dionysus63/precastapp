-- Boots (the rubber boots of a round structure's pipe openings) get their own
-- row in the discounts table. No DiscountRule row is added here: a group
-- with no row has no discount, and the Pricing screen creates the row the
-- first time a percent is typed. (PostgreSQL also refuses to use a new enum
-- value in the migration that adds it.)
ALTER TYPE "DiscountGroup" ADD VALUE 'BOOTS';
