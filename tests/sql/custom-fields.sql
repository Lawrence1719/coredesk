-- Exercise the storage rules without using the UI or any application service.
BEGIN;
DO $test$
DECLARE
  tenant uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  field uuid := gen_random_uuid();
BEGIN
  INSERT INTO organization(id,name,slug,created_at)
    VALUES(tenant,'Fields','fields-test',now()),(other,'Other','fields-other-test',now());
  INSERT INTO product(id,org_id,name,sku) VALUES(item,tenant,'Tea','TEA');
  INSERT INTO custom_field_set(org_id,target,fields) VALUES
    (tenant,'product',jsonb_build_array(jsonb_build_object('id',field,'archived',false)));
  BEGIN
    INSERT INTO product_fields(org_id,record_id,contents) VALUES(other,item,'{}');
    RAISE EXCEPTION 'Cross-business record accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO product_fields(org_id,record_id,contents) VALUES(tenant,item,'{"unknown":"test"}');
    RAISE EXCEPTION 'Unknown field accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO product_fields(org_id,record_id,contents) VALUES(tenant,item,jsonb_build_object(field,1));
    RAISE EXCEPTION 'Non-string answer accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO product_fields(org_id,record_id,contents) VALUES(tenant,item,jsonb_build_object(field,'green'));
  UPDATE custom_field_set SET fields=jsonb_set(fields,'{0,archived}','true') WHERE org_id=tenant;
  BEGIN
    UPDATE product_fields SET contents='{}' WHERE record_id=item;
    RAISE EXCEPTION 'Archived field erased';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE org_features SET settings='{"modules":{"inventory":false}}' WHERE org_id=tenant;
  BEGIN
    UPDATE product_fields SET revision=2 WHERE record_id=item;
    RAISE EXCEPTION 'Wrote to disabled module';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE custom_field_set SET revision=2 WHERE org_id=tenant;
    RAISE EXCEPTION 'Changed fields for disabled module';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $test$;
ROLLBACK;
