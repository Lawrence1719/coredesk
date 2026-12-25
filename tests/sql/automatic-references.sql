BEGIN;
DO $test$
DECLARE
  business uuid := gen_random_uuid();
  contact uuid;
  code text;
BEGIN
  INSERT INTO organization(id,name,slug,created_at) VALUES(business,'References',business::text,now());
  INSERT INTO customer(org_id,name) VALUES(business,'Buyer') RETURNING id,business_ref INTO contact,code;
  IF code IS DISTINCT FROM 'CON-000001' THEN RAISE EXCEPTION 'Missing contact reference'; END IF;
  UPDATE customer SET is_supplier=true WHERE id=contact;
  IF (SELECT business_ref FROM customer WHERE id=contact) IS DISTINCT FROM code THEN
    RAISE EXCEPTION 'Role change generated a new identity';
  END IF;
  BEGIN
    UPDATE customer SET business_ref=NULL WHERE id=contact;
    RAISE EXCEPTION 'Removed reference';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO customer(org_id,name,business_ref) VALUES(business,'Bad','CON-999999');
    RAISE EXCEPTION 'Forged reference';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO product(org_id,name,barcode) VALUES(business,'Tea','sku-000001') RETURNING sku INTO code;
  IF code IS DISTINCT FROM 'SKU-000002' THEN RAISE EXCEPTION 'Barcode was reused'; END IF;
  BEGIN
    INSERT INTO catalog_item(org_id,kind,name,sku,unit,currency,price_cents)
      VALUES(business,'good','Other','Sku-000002','ea','USD',100);
    RAISE EXCEPTION 'Cross-table scan collision accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    UPDATE product SET sku='' WHERE org_id=business;
    RAISE EXCEPTION 'Cleared SKU';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  DELETE FROM product WHERE org_id=business;
  BEGIN
    INSERT INTO product(org_id,name,sku) VALUES(business,'Other',code);
    RAISE EXCEPTION 'Recycled retired label';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $test$;
ROLLBACK;
