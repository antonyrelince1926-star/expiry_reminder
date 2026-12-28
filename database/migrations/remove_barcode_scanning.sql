-- One-time migration for databases created with the previous schema.
-- Back up the database before running: product barcode values are removed.
USE `expirybox`;

ALTER TABLE `products`
  DROP INDEX `idx_products_barcode`,
  DROP COLUMN `barcode`,
  DROP COLUMN `source`;

UPDATE `product_images`
SET `image_type` = 'additional'
WHERE `image_type` = 'barcode';

ALTER TABLE `product_images`
  MODIFY `image_type` ENUM('product', 'expiry_label', 'additional')
  NOT NULL DEFAULT 'product';
