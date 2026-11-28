#!/usr/bin/env python3
"""Convert selected tables from a trusted SQLite export, or one CSV, to portable snapshot v1."""
import argparse
import csv
import json
import re
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, List, Optional


def name(value: str) -> str:
    if not re.fullmatch(r'[a-z][a-z0-9_]{0,62}', value):
        raise ValueError(f'Use lowercase SQL identifiers in the export: {value!r}')
    return value


def table(table_name: str, columns: List[Dict[str, str]], pk: Optional[str], rows: List[list]) -> dict:
    if not columns or len({c['name'] for c in columns}) != len(columns):
        raise ValueError('Expected distinct column names.')
    if not pk:
        pk = 'source_row_id'
        while pk in {c['name'] for c in columns}:
            pk += '_'
        columns.insert(0, {'name': name(pk), 'type': 'bigint'})
        for i, row in enumerate(rows, 1):
            row.insert(0, str(i))
    return {'name': name(table_name), 'columns': columns, 'primaryKey': pk, 'rows': rows}


def export_csv(path: Path, table_name: str) -> dict:
    with path.open(encoding='utf-8-sig', newline='') as src:
        reader = csv.reader(src, strict=True)
        columns = [{'name': name(c), 'type': 'text'} for c in next(reader, [])]
        rows = list(reader)
    if any(len(row) != len(columns) for row in rows):
        raise ValueError('CSV rows must match the header width.')
    return table(table_name, columns, None, rows)


def cell(value: Any) -> Optional[str]:
    if isinstance(value, bytes):
        raise ValueError('Binary data is not supported. Export an explicit text representation.')
    return None if value is None else str(value)


def export_sqlite(path: Path, names: List[str]) -> List[dict]:
    tables = []
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        db.execute('BEGIN')
        for target in map(name, names):
            if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (target,)).fetchone():
                raise ValueError(f'Table not found: {target}')
            info = list(db.execute(f'PRAGMA table_info("{target}")'))
            columns = []
            for _, col, typ, *_ in info:
                typ = typ.upper().strip()
                dest = 'bigint' if 'INT' in typ else 'numeric' if re.match('REAL|FLOAT|DOUBLE|NUMERIC|DECIMAL', typ) else 'text'
                columns.append({'name': name(col), 'type': dest})
            keys = [c for i, c in enumerate(columns) if info[i][5]]
            fields = ','.join('"' + c['name'] + '"' for c in columns)
            rows = [[cell(v) for v in row] for row in db.execute(f'SELECT {fields} FROM "{target}"')]
            pk = keys[0]['name'] if len(keys) == 1 and keys[0]['type'] in ('text', 'bigint') else None
            if pk:
                key_index = [c['name'] for c in columns].index(pk)
                if any(row[key_index] is None for row in rows):
                    pk = None
            tables.append(table(target, columns, pk, rows))
    return tables


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('format', choices=['csv', 'sqlite'])
    parser.add_argument('file', type=Path)
    parser.add_argument('--at', required=True, help='Actual UTC snapshot time: YYYY-MM-DDTHH:MM:SSZ')
    parser.add_argument('--table', required=True, action='append', help='Repeat for each SQLite table to include')
    args = parser.parse_args()
    try:
        if args.format == 'csv' and len(args.table) != 1:
            raise ValueError('A CSV represents exactly one table.')
        tables = [export_csv(args.file, args.table[0])] if args.format == 'csv' else export_sqlite(args.file, args.table)
        json.dump({'version': 1, 'name': args.file.name, 'snapshotAt': args.at, 'tables': tables}, sys.stdout, ensure_ascii=False)
    except (OSError, csv.Error, ValueError, sqlite3.Error) as exc:
        parser.exit(1, f'Export failed: {exc}\n')


if __name__ == '__main__':
    main()
