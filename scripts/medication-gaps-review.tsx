import React from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { apiClient } from '../src/lib/apiClient'
import MedicationMissingInformation from '../src/pages/Admin/MedicationMissingInformation'
import '../src/styles/index.css'
import '../src/styles/admin/AdminShared.css'
import '../src/styles/admin/shared/AdminEntityManagement.css'
import '../src/styles/admin/ProductStockRecords.css'
import '../src/styles/admin/ProductsStockWorkspace.css'

const records = [
  { id: 1, product_id: 1, name: 'Example medication 5 mg tablets', sku: 'EXAMPLE-5MG', strength: '5 mg', pack_size: '30 tablets', stock_quantity: 28, missing_fields: ['Patient leaflet source URL', 'Patient leaflet version', 'Directions for use', 'Warnings', 'Contraindications', 'Side effects', 'Professional reviewer', 'Professional review date'], batches: [{ id: 1, store: 'Example branch', quantity: 28, batch_number: '', supplier: '', expiry_date: null, missing_fields: ['Batch number', 'Supplier', 'Expiry date'], pos_synced: true }] },
  { id: 2, product_id: 2, name: 'Example medication 10 mg tablets', sku: 'EXAMPLE-10MG', strength: '10 mg', pack_size: '30 tablets', stock_quantity: 0, missing_fields: ['Patient leaflet source URL', 'Professional reviewer'], batches: [] },
]
// This preview uses synthetic records only and never sends network requests.
apiClient.defaults.adapter = async config => {
  const query = config.params || {}
  const filtered = records.filter(row => (!query.search || `${row.name} ${row.sku}`.toLowerCase().includes(String(query.search).toLowerCase())) && (!query.stock || (query.stock === 'in_stock' ? row.stock_quantity > 0 : row.stock_quantity === 0)) && (!query.missing || (['batch', 'batch_number', 'supplier', 'expiry_date'].includes(query.missing) ? row.batches.length > 0 : row.missing_fields.length > 0)))
  return { data: { records: filtered, total: filtered.length, page: 1, pages: 1, summary: { medications: 2, with_stock: 1, medicine_details: 2, batches: 1 }, filters: [{value:'supplier',label:'Supplier'}, {value:'pil_source_url',label:'Patient leaflet source URL'}] }, status: 200, statusText: 'OK', headers: {}, config }
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><MemoryRouter><main className="category-management ps-workspace" style={{padding: 28}}><p style={{fontSize: 12, color: '#64748b'}}>Local admin preview · Synthetic medication records</p><header className="category-management__header"><h1>Products &amp; Stock</h1></header><nav className="ps-tabs" aria-label="Preview navigation"><button>Items</button><button>Manage stock</button><button aria-pressed="true">Missing information</button><button>Stores</button></nav><MedicationMissingInformation /></main></MemoryRouter></React.StrictMode>)
