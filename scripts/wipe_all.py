"""One-time script to wipe legacy rows from the four data tables before multi-shop cutover."""

import boto3

REGION = "ap-south-1"
TABLES = [
    ("khata_customers", ["customer_id"]),
    ("khata_entries", ["customer_id", "ts"]),
    ("khata_reminders", ["customer_id"]),
    ("khata_summaries", ["date"]),
]


def _wipe_table(ddb, name: str, key_names: list[str]) -> int:
    tbl = ddb.Table(name)
    expr_names = {f"#k{i}": k for i, k in enumerate(key_names)}
    proj = ",".join(expr_names.keys())
    items = []
    resp = tbl.scan(ProjectionExpression=proj, ExpressionAttributeNames=expr_names)
    items.extend(resp.get("Items", []))
    while "LastEvaluatedKey" in resp:
        resp = tbl.scan(
            ExclusiveStartKey=resp["LastEvaluatedKey"],
            ProjectionExpression=proj,
            ExpressionAttributeNames=expr_names,
        )
        items.extend(resp.get("Items", []))
    if items:
        with tbl.batch_writer() as batch:
            for item in items:
                batch.delete_item(Key={k: item[k] for k in key_names})
    return len(items)


if __name__ == "__main__":
    ddb = boto3.resource("dynamodb", region_name=REGION)
    for table_name, keys in TABLES:
        count = _wipe_table(ddb, table_name, keys)
        print(f"{table_name}: deleted {count}")
