import { execFile } from 'child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

/**
 * Read-only SQLite access through Windows' own `winsqlite3.dll`, so Harbor
 * needs no native dependency to look inside another launcher's database.
 * Nothing is ever written: the query runs against the file as it is, or
 * against a temporary copy when the owning client keeps it locked.
 */

const QUERY_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class HarborSqlite
{
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_open_v2(
        [MarshalAs(UnmanagedType.LPUTF8Str)] string filename,
        out IntPtr db,
        int flags,
        IntPtr vfs);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_prepare_v2(
        IntPtr db,
        [MarshalAs(UnmanagedType.LPUTF8Str)] string sql,
        int nBytes,
        out IntPtr stmt,
        IntPtr tail);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_step(IntPtr stmt);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern IntPtr sqlite3_column_text(IntPtr stmt, int column);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_column_count(IntPtr stmt);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_finalize(IntPtr stmt);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_close(IntPtr db);

    private static string Utf8(IntPtr pointer)
    {
        if (pointer == IntPtr.Zero) return null;
        int length = 0;
        while (Marshal.ReadByte(pointer, length) != 0) length++;
        byte[] bytes = new byte[length];
        Marshal.Copy(pointer, bytes, 0, length);
        return Encoding.UTF8.GetString(bytes);
    }

    public static string[][] Query(string path, string sql)
    {
        IntPtr db;
        int rc = sqlite3_open_v2(path, out db, 1, IntPtr.Zero);
        if (rc != 0)
        {
            if (db != IntPtr.Zero) sqlite3_close(db);
            throw new Exception("open failed: " + rc);
        }

        IntPtr stmt;
        rc = sqlite3_prepare_v2(db, sql, -1, out stmt, IntPtr.Zero);
        if (rc != 0)
        {
            sqlite3_close(db);
            throw new Exception("prepare failed: " + rc);
        }

        int columns = sqlite3_column_count(stmt);
        var rows = new List<string[]>();
        while (sqlite3_step(stmt) == 100)
        {
            var row = new string[columns];
            for (int i = 0; i < columns; i++) row[i] = Utf8(sqlite3_column_text(stmt, i));
            rows.Add(row);
        }

        sqlite3_finalize(stmt);
        sqlite3_close(db);
        return rows.ToArray();
    }
}
'@
$rows = [HarborSqlite]::Query($env:HARBOR_SQLITE_DB, $env:HARBOR_SQLITE_SQL)
$out = @()
foreach ($row in $rows) { $out += ,@($row) }
ConvertTo-Json -InputObject @($out) -Compress -Depth 6
`

function runQuery(script: string, env: Record<string, string>): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        windowsHide: true,
        timeout: 20000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, ...env }
      },
      (error, stdout) => resolve(error ? null : String(stdout))
    )
  })
}

export interface SqliteQueryOptions {
  /**
   * Copy the database (plus its `-wal`/`-shm` companions) before reading.
   * Clients like GOG Galaxy keep the file open, and a snapshot never disturbs
   * the live one.
   */
  snapshot?: boolean
}

/** Rows as text: `null` means SQL NULL. Throws when the query can't run. */
export async function querySqlite(
  dbPath: string,
  sql: string,
  options: SqliteQueryOptions = {}
): Promise<(string | null)[][]> {
  let target = dbPath
  let tempDir: string | null = null

  if (options.snapshot) {
    tempDir = mkdtempSync(join(tmpdir(), 'harbor-sqlite-'))
    target = join(tempDir, 'snapshot.db')
    try {
      copyFileSync(dbPath, target)
      for (const suffix of ['-wal', '-shm']) {
        if (existsSync(dbPath + suffix)) copyFileSync(dbPath + suffix, target + suffix)
      }
    } catch (error) {
      rmSync(tempDir, { recursive: true, force: true })
      throw error
    }
  }

  try {
    const stdout = await runQuery(QUERY_SCRIPT, {
      HARBOR_SQLITE_DB: target,
      HARBOR_SQLITE_SQL: sql
    })
    if (stdout === null) throw new Error('The SQLite query could not run.')
    const text = stdout.trim()
    if (!text) return []
    const parsed = JSON.parse(text) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed as (string | null)[][]
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  }
}
