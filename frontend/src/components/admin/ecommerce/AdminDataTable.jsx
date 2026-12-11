import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiSearch,
  FiPlus,
  FiDownload,
  FiRefreshCw,
  FiChevronDown,
  FiChevronRight,
  FiFilter,
  FiX,
  FiFileText,
} from 'react-icons/fi';
import IdChip from '../../shared/IdChip';
import { loadTableDefaults } from '../../../utils/adminTableDefaults';
import { idMatches } from '../../../utils/shortId';

const FILTER_OPERATORS = [
  { value: 'contains', label: 'Contains' },
  { value: 'equals', label: 'Is equal to' },
  { value: 'gt', label: 'Greater than' },
  { value: 'lt', label: 'Less than' },
];

const emptyFilterRow = (defaultField) => ({ field: defaultField || '', operator: 'equals', value: '' });

const matchesFilter = (row, filter, fieldMeta) => {
  if (!filter.field || filter.value === '' || filter.value == null) return true;
  const raw = row[filter.field];
  const isDate = fieldMeta?.type === 'date';
  const isNumber = fieldMeta?.type === 'number';

  if (filter.operator === 'contains') {
    return String(raw ?? '').toLowerCase().includes(String(filter.value).toLowerCase());
  }
  if (filter.operator === 'equals') {
    if (isDate) {
      const d = raw ? new Date(raw) : null;
      const a = d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '';
      return a === filter.value;
    }
    if (isNumber) return Number(raw) === Number(filter.value);
    return String(raw ?? '').toLowerCase() === String(filter.value).toLowerCase();
  }
  // gt / lt — numeric or date comparison
  const a = isDate ? Date.parse(raw) : Number(raw);
  const b = isDate ? Date.parse(filter.value) : Number(filter.value);
  if (Number.isNaN(a) || Number.isNaN(b)) return true;
  return filter.operator === 'gt' ? a > b : a < b;
};

export const AdminDataTable = ({
  title,
  columns = [],
  data = [],
  searchPlaceholder = 'Search...',
  onSearch,
  onCreate,
  createLabel = 'Create',
  onExport,
  onExportCsv,
  onExportExcel,
  onReload,
  showCreate = true,
  showExport = true,
  showReload = true,
  showBulkActions = true,
  showFilters = true,
  filterFields,
  bulkStatusOptions = ['Published', 'Pending', 'Draft'],
  onBulkStatusChange,
  onBulkDelete,
  deleteRow,
  onAfterBulk,
  exportName,
  extraHeaderActions,
  emptyMessage = 'No data to display',
  onRowClick,
}) => {
  const [selectedRows, setSelectedRows] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterRows, setFilterRows] = useState([emptyFilterRow()]);
  const [appliedFilters, setAppliedFilters] = useState([]);

  const availableFields = useMemo(() => {
    if (filterFields && filterFields.length) return filterFields;
    // Guess date / number columns from the data when the page did not say.
    const guess = (key) => {
      const sample = data.map((r) => r?.[key]).find((v) => v !== '' && v != null);
      if (typeof sample === 'number') return 'number';
      if (typeof sample === 'string' && /^\d{4}-\d{2}-\d{2}/.test(sample) && !Number.isNaN(Date.parse(sample))) return 'date';
      if (/(^|_)(date|createdAt|updatedAt|issuedAt|paidAt)$/i.test(key)) return 'date';
      return 'text';
    };
    return columns
      .filter((c) => c.accessor && typeof c.accessor === 'string')
      .map((c) => ({ key: c.accessor, label: c.header, type: c.filterType || guess(c.accessor) }));
  }, [filterFields, columns, data]);

  const fieldMetaByKey = useMemo(
    () => Object.fromEntries(availableFields.map((f) => [f.key, f])),
    [availableFields]
  );
  const [pageSize, setPageSize] = useState(10);
  // Admin → Settings → Datatables
  const [tableDefaults, setTableDefaults] = useState({ showSearch: true, showExport: true });
  useEffect(() => {
    let live = true;
    loadTableDefaults().then((d) => {
      if (!live) return;
      setTableDefaults(d);
      setPageSize(d.pageLength);
    });
    return () => { live = false; };
  }, []);
  const [currentPage, setCurrentPage] = useState(1);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkChangesOpen, setBulkChangesOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [bulkStatus, setBulkStatus] = useState(bulkStatusOptions[0] || '');
  const [exportOpen, setExportOpen] = useState(false);
  const bulkRef = useRef(null);
  const exportRef = useRef(null);
  const hasExportFormats = Boolean(onExportCsv || onExportExcel);

  useEffect(() => {
    const onDocClick = (e) => {
      if (bulkRef.current && !bulkRef.current.contains(e.target)) {
        setBulkOpen(false);
        setBulkChangesOpen(false);
      }
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    setBulkStatus(bulkStatusOptions[0] || '');
  }, [bulkStatusOptions]);

  const keyOf = (row, i) => String(row?._id ?? row?.id ?? `row-${i}`);

  const toggleSelectRow = (key) => {
    if (selectedRows.includes(key)) {
      setSelectedRows(selectedRows.filter((k) => k !== key));
    } else {
      setSelectedRows([...selectedRows, key]);
    }
  };

  const filteredData = data.filter((item) => {
    if (searchTerm) {
      const matchesSearch =
        idMatches(item._id ?? item.id, searchTerm) ||
        Object.values(item).some((val) => String(val).toLowerCase().includes(searchTerm.toLowerCase()));
      if (!matchesSearch) return false;
    }
    return appliedFilters.every((filter) => matchesFilter(item, filter, fieldMetaByKey[filter.field]));
  });

  // "Select all" picks every row that matches the search and filters.
  const toggleSelectAll = (e) => {
    setSelectedRows(e.target.checked ? filteredData.map((row) => keyOf(row, data.indexOf(row))) : []);
  };

  const totalPages = Math.ceil(filteredData.length / pageSize) || 1;
  const paginatedData = filteredData.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const selectedItems = data.filter((row, i) => selectedRows.includes(keyOf(row, i)));
  const canBulkStatus = Boolean(onBulkStatusChange);
  const canBulkDelete = Boolean(onBulkDelete || deleteRow);
  const bulkAvailable = showBulkActions && (canBulkStatus || canBulkDelete);

  const requireSelection = () => {
    if (!selectedItems.length) {
      window.alert('Please select at least one record.');
      return false;
    }
    return true;
  };

  const openStatusModal = () => {
    if (!requireSelection()) return;
    setBulkOpen(false);
    setBulkChangesOpen(false);
    setStatusModalOpen(true);
  };

  const applyBulkStatus = async () => {
    if (!requireSelection()) return;
    try {
      await onBulkStatusChange?.(selectedItems, bulkStatus);
      setStatusModalOpen(false);
      setSelectedRows([]);
    } catch (err) {
      window.alert(err?.message || 'Bulk status update failed');
    }
  };

  const applyBulkDelete = async () => {
    if (!requireSelection()) return;
    if (!window.confirm(`Delete ${selectedItems.length} selected record(s)?`)) return;
    setBulkOpen(false);
    setBulkChangesOpen(false);
    try {
      if (onBulkDelete) {
        await onBulkDelete(selectedItems);
      } else {
        // One by one, so one refusal (e.g. a record still in use) does not stop the rest.
        const failed = [];
        for (const row of selectedItems) {
          try {
            await deleteRow(row);
          } catch (err) {
            failed.push(err?.response?.data?.message || err?.parsedMessage || err?.message || 'failed');
          }
        }
        await onAfterBulk?.();
        if (failed.length) {
          window.alert(`${selectedItems.length - failed.length} deleted, ${failed.length} not deleted: ${[...new Set(failed)].join('; ')}`);
        }
      }
      setSelectedRows([]);
    } catch (err) {
      window.alert(err?.message || 'Bulk delete failed');
    }
  };

  // Export what is on screen (search + filters applied) when the page has no export of its own.
  const exportCsv = () => {
    const cols = columns.filter((c) => c.accessor && c.accessor !== 'actions' && c.accessor !== 'operations');
    const text = (row, col) => {
      const v = col.exportValue ? col.exportValue(row) : row[col.accessor];
      if (v == null) return '';
      if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? x?.name ?? '' : x)).join(', ');
      if (typeof v === 'object') return v.name ?? v.title ?? v.label ?? '';
      return String(v);
    };
    const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = (selectedItems.length ? selectedItems : filteredData);
    const csv = [cols.map((c) => quote(c.header || c.accessor)).join(','), ...rows.map((r) => cols.map((c) => quote(text(r, c))).join(','))].join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(exportName || title || 'export').toString().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const updateFilterRow = (index, patch) => {
    setFilterRows((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const addFilterRow = () => setFilterRows((rows) => [...rows, emptyFilterRow()]);

  const applyFilters = () => {
    setAppliedFilters(filterRows.filter((r) => r.field && r.value !== ''));
  };

  const closeFilters = () => {
    setFiltersOpen(false);
  };

  return (
    <div className="bg-white rounded-md border border-slate-200 shadow-2xs relative">
      {showFilters && filtersOpen && (
        <div className="p-4 border-b border-slate-200 bg-slate-50/40">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-bold text-slate-800">Filters</h4>
            <button type="button" onClick={closeFilters} className="text-slate-400 hover:text-slate-700">
              <FiX size={16} />
            </button>
          </div>
          <div className="space-y-2.5">
            {filterRows.map((row, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <select
                  value={row.field}
                  onChange={(e) => updateFilterRow(index, { field: e.target.value })}
                  className="border border-slate-300 rounded-md text-xs py-1.5 px-2.5 bg-white focus:outline-hidden focus:border-blue-500 min-w-[150px]"
                >
                  <option value="">Select field</option>
                  {availableFields.map((f) => (
                    <option key={f.key} value={f.key}>{f.label}</option>
                  ))}
                </select>
                <select
                  value={row.operator}
                  onChange={(e) => updateFilterRow(index, { operator: e.target.value })}
                  className="border border-slate-300 rounded-md text-xs py-1.5 px-2.5 bg-white focus:outline-hidden focus:border-blue-500 min-w-[130px]"
                >
                  {FILTER_OPERATORS.map((op) => (
                    <option key={op.value} value={op.value}>{op.label}</option>
                  ))}
                </select>
                <input
                  type={fieldMetaByKey[row.field]?.type === 'date' ? 'date' : fieldMetaByKey[row.field]?.type === 'number' ? 'number' : 'text'}
                  value={row.value}
                  onChange={(e) => updateFilterRow(index, { value: e.target.value })}
                  placeholder="Value"
                  className="border border-slate-300 rounded-md text-xs py-1.5 px-2.5 focus:outline-hidden focus:border-blue-500 min-w-[150px]"
                />
                {filterRows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setFilterRows((rows) => rows.filter((_, i) => i !== index))}
                    className="text-slate-400 hover:text-rose-600"
                    title="Remove filter"
                  >
                    <FiX size={15} />
                  </button>
                )}
              </div>
            ))}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={addFilterRow}
                className="px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
              >
                Add additional filter
              </button>
              <button
                type="button"
                onClick={applyFilters}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-semibold transition"
              >
                Apply
              </button>
              {appliedFilters.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterRows([emptyFilterRow()]);
                    setAppliedFilters([]);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-rose-600 hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <div className="p-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {bulkAvailable && (
            <div className="relative inline-block" ref={bulkRef}>
              <button
                type="button"
                onClick={() => {
                  setBulkOpen((v) => !v);
                  setBulkChangesOpen(false);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
              >
                <span>Bulk Actions</span>
                <FiChevronDown size={13} className="text-slate-500" />
              </button>

              {bulkOpen ? (
                <div className="absolute left-0 top-full mt-1 z-40 min-w-[180px] bg-white border border-slate-200 rounded-md shadow-lg py-1">
                  {canBulkStatus ? (
                  <div
                    className="relative"
                    onMouseEnter={() => setBulkChangesOpen(true)}
                    onMouseLeave={() => setBulkChangesOpen(false)}
                  >
                    <button
                      type="button"
                      className="w-full flex items-center justify-between px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                      onClick={() => setBulkChangesOpen((v) => !v)}
                    >
                      <span>Bulk changes</span>
                      <FiChevronRight size={13} className="text-slate-400" />
                    </button>
                    {bulkChangesOpen ? (
                      <div className="absolute left-full top-0 ml-0.5 min-w-[140px] bg-white border border-slate-200 rounded-md shadow-lg py-1">
                        <button
                          type="button"
                          className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                          onClick={openStatusModal}
                        >
                          Status
                        </button>
                      </div>
                    ) : null}
                  </div>
                  ) : null}
                  {canBulkDelete ? (
                    <button
                      type="button"
                      className="w-full text-left px-3 py-2 text-xs text-rose-600 hover:bg-rose-50 border-t border-slate-100"
                      onClick={applyBulkDelete}
                    >
                      Delete selected{selectedItems.length ? ` (${selectedItems.length})` : ''}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          {showFilters && (
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-md text-xs font-medium transition ${
                appliedFilters.length ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FiFilter size={13} className={appliedFilters.length ? 'text-blue-600' : 'text-slate-500'} />
              <span>Filters</span>
              {appliedFilters.length > 0 && (
                <span className="bg-blue-600 text-white text-[10px] font-bold rounded-full h-4 w-4 flex items-center justify-center">
                  {appliedFilters.length}
                </span>
              )}
            </button>
          )}

          {tableDefaults.showSearch && <div className="relative">
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
                if (onSearch) onSearch(e.target.value);
              }}
              className="w-48 sm:w-64 border border-slate-300 rounded-md text-xs py-1.5 pl-3 !pr-8 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
            <FiSearch className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={13} />
          </div>}
        </div>

        <div className="flex items-center gap-2">
          {extraHeaderActions}

          {showCreate && (
            <button
              type="button"
              onClick={onCreate}
              className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-semibold shadow-xs transition"
            >
              <FiPlus size={14} />
              <span>{createLabel}</span>
            </button>
          )}

          {showExport && tableDefaults.showExport && hasExportFormats && (
            <div className="relative inline-block" ref={exportRef}>
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                className="flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
              >
                <FiDownload size={13} className="text-slate-500" />
                <span>Export</span>
                <FiChevronDown size={12} className="text-slate-400" />
              </button>
              {exportOpen && (
                <div className="absolute right-0 top-full mt-1 z-40 min-w-[140px] bg-white border border-slate-200 rounded-md shadow-lg py-1">
                  {onExportCsv && (
                    <button
                      type="button"
                      className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                      onClick={() => { setExportOpen(false); onExportCsv(); }}
                    >
                      <FiFileText size={13} className="text-emerald-600" /> CSV
                    </button>
                  )}
                  {onExportExcel && (
                    <button
                      type="button"
                      className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                      onClick={() => { setExportOpen(false); onExportExcel(); }}
                    >
                      <FiFileText size={13} className="text-blue-600" /> Excel
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {showExport && tableDefaults.showExport && !hasExportFormats && (
            <button
              type="button"
              onClick={onExport || exportCsv}
              title={onExport ? 'Export' : `Download ${selectedItems.length ? 'selected rows' : 'this list'} as CSV (opens in Excel)`}
              className="flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
            >
              <FiDownload size={13} className="text-slate-500" />
              <span>Export</span>
            </button>
          )}

          {showReload && (
            <button
              type="button"
              onClick={onReload}
              className="flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
              title="Reload table"
            >
              <FiRefreshCw size={13} className="text-slate-500" />
              <span>Reload</span>
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              <th className="w-10 px-3 py-2.5 text-center">
                <input
                  type="checkbox"
                  onChange={toggleSelectAll}
                  checked={filteredData.length > 0 && selectedItems.length === filteredData.length}
                  className="rounded-sm border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                />
              </th>
              {columns.map((col, idx) => (
                <th
                  key={idx}
                  className={`px-3.5 py-2.5 ${col.className || ''}`}
                  style={{ width: col.width }}
                >
                  <div className={`flex items-center gap-1 select-none ${col.className?.includes('text-center') ? 'justify-center' : ''} ${col.className?.includes('text-right') ? 'justify-end' : ''}`}>
                    <span>{col.header}</span>
                    {col.sortable !== false && (
                      <span className="text-slate-400 text-[9px]">↕</span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
            {paginatedData.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="text-center py-10 text-slate-400 font-normal"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginatedData.map((row, rowIdx) => {
                const rowKey = keyOf(row, data.indexOf(row));
                const isSelected = selectedRows.includes(rowKey);
                return (
                  <tr
                    key={rowKey}
                    onClick={() => onRowClick && onRowClick(row)}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      isSelected ? 'bg-blue-50/40' : ''
                    } ${onRowClick ? 'cursor-pointer' : ''}`}
                  >
                    <td
                      className="w-10 px-3 py-2.5 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(rowKey)}
                        className="rounded-sm border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                      />
                    </td>
                    {columns.map((col, colIdx) => (
                      <td key={colIdx} className={`px-3.5 py-2.5 ${col.className || ''}`}>
                        {col.cell
                          ? col.cell(row, rowIdx)
                          : col.accessor === 'id'
                            ? <IdChip id={row._id ?? row.id} />
                            : row[col.accessor]}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="p-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="border border-slate-300 rounded-md py-1 px-2 text-xs bg-white focus:outline-hidden"
          >
            <option value={10}>10</option>
            <option value={30}>30</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={500}>500</option>
          </select>
          <span>
            {filteredData.length === 0
              ? 'No record'
              : `Show from ${(currentPage - 1) * pageSize + 1} to ${Math.min(
                  currentPage * pageSize,
                  filteredData.length
                )} in ${filteredData.length} records`}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1 border border-slate-300 rounded-md text-xs hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none"
          >
            « Previous
          </button>
          <span className="px-2.5 py-1 bg-blue-600 text-white rounded-md text-xs font-semibold">
            {currentPage}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1 border border-slate-300 rounded-md text-xs hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none"
          >
            Next »
          </button>
        </div>
      </div>

      {statusModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-md shadow-xl w-full max-w-sm border border-slate-200">
            <div className="px-4 py-3 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-800">Bulk change status</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Apply to {selectedItems.length} selected record(s)
              </p>
            </div>
            <div className="p-4 space-y-3">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              >
                {bulkStatusOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusModalOpen(false)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyBulkStatus}
                className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-md hover:bg-blue-700"
              >
                Submit
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default AdminDataTable;
