import React from 'react';

/**
 * A list that reads well on every screen: a table on wide screens (scrolls sideways if it has
 * to), one card per row on phones, where a wide table could not be scrolled (QA 11 Dec 2026).
 *
 * columns: [{ key, label, render?: (row) => node, title?: true }]
 *   `title` columns head each card; the rest show as "label: value" lines.
 * actions: (row) => node, shown at the bottom of a card and in the last table column.
 */
const RowCards = ({ columns, rows, rowKey = (r) => r._id || r.id, empty = 'Nothing here yet.', actions, onRowClick }) => {
  const cell = (col, row) => (col.render ? col.render(row) : row[col.key] ?? '—');
  const titles = columns.filter((c) => c.title);
  const lines = columns.filter((c) => !c.title);

  if (!rows.length) {
    return <div className="admin-card p-6 text-center text-xs text-slate-500">{empty}</div>;
  }

  return (
    <>
      <div className="admin-card hidden md:block overflow-x-auto">
        <table className="admin-table min-w-full">
          <thead>
            <tr>
              {columns.map((c) => <th key={c.key}>{c.label}</th>)}
              {actions ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} className={onRowClick ? 'cursor-pointer' : ''}>
                {columns.map((c) => <td key={c.key}>{cell(c, row)}</td>)}
                {actions ? <td className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>{actions(row)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden flex flex-col gap-2.5">
        {rows.map((row) => (
          <div
            key={rowKey(row)}
            className={`admin-card p-3.5 ${onRowClick ? 'cursor-pointer' : ''}`}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
          >
            {titles.length ? (
              <div className="flex items-start justify-between gap-2 mb-2">
                {titles.map((c) => <div key={c.key} className="text-sm font-semibold text-slate-800 min-w-0 break-words">{cell(c, row)}</div>)}
              </div>
            ) : null}
            <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1.5 text-xs">
              {lines.map((c) => (
                <React.Fragment key={c.key}>
                  <dt className="text-slate-500">{c.label}</dt>
                  <dd className="text-slate-800 text-right min-w-0 break-words">{cell(c, row)}</dd>
                </React.Fragment>
              ))}
            </dl>
            {actions ? (
              <div className="flex flex-wrap justify-end gap-2 mt-3" onClick={(e) => e.stopPropagation()}>{actions(row)}</div>
            ) : null}
          </div>
        ))}
      </div>
    </>
  );
};

export default RowCards;
