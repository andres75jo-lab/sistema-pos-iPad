
-- Move data from pos_db to pos_db_0001
INSERT INTO pos_db_0001.attendance (employee_id, employee_name, clock_in, clock_out, store)
SELECT employee_id, employee_name, clock_in, clock_out, store
FROM pos_db.attendance
WHERE employee_name IN ('coco', 'mariana', 'luis', 'tecnologymaps');

-- Clear pos_db attendance
TRUNCATE TABLE pos_db.attendance;
