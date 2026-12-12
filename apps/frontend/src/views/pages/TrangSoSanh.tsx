import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { MAX_COMPARISON_PRODUCTS, useComparison } from '../../controllers/state/comparison-context'
import { useProductsController } from '../../controllers/catalog/useProductsController'
import { formatCurrency } from '../utils/formatCurrency'
import { normalizeComparisonValue } from '../../models/planning/normalize-comparison'
import { ComparisonProductPicker } from '../components/product/ComparisonProductPicker'

const EMPTY_PRODUCTS: NonNullable<ReturnType<typeof useComparison>>['products'] = []
export function TrangSoSanh() {
  const comparison = useComparison()
  const { search } = useLocation()
  const { products: catalogue, isLoading, errorMessage, retry } = useProductsController()
  const [different, setDifferent] = useState(false)
  const load = comparison?.load
  useEffect(() => {
    const param = new URLSearchParams(search).get('ids')
    if (!param || !load) return
    const parts = param.split(',')
    if (parts.length <= MAX_COMPARISON_PRODUCTS && parts.every((part) => /^[1-9]\d{0,9}$/.test(part))) load(parts.map(Number))
  }, [search, load])
  const products = comparison?.products ?? EMPTY_PRODUCTS
  const labels = useMemo(() => [...new Set(products.flatMap((product) => Array.isArray(product.technicalSpecifications) ? product.technicalSpecifications.map((spec) => spec.label).filter(Boolean) : []))], [products])
  if (!comparison) return null
  const options = catalogue.filter((product) => product.isComparable !== false && ['ACTIVE', 'OUT_OF_STOCK'].includes(product.status) && product.category && !products.some((selected) => selected.id === product.id))
  const rows = [
    { label: 'Thương hiệu', values: products.map((p) => p.brand?.name || '') },
    { label: 'Đơn vị bán', values: products.map((p) => p.unit || '') },
    ...labels.map((label) => ({ label, values: products.map((p) => Array.isArray(p.technicalSpecifications) ? p.technicalSpecifications.find((spec) => spec.label === label)?.value ?? '' : '') })),
  ].filter((row) => !different || new Set(row.values.map(normalizeComparisonValue)).size > 1)
  return <main className="comparison-page">
    <nav aria-label="Đường dẫn"><Link to="/">Trang chủ</Link> / So sánh sản phẩm</nav>
    <div className="comparison-page__heading"><div><h1>So sánh sản phẩm</h1><p>Đối chiếu thông tin các sản phẩm bạn quan tâm.</p></div><div><label className="comparison-page__difference"><input type="checkbox" checked={different} onChange={(event) => setDifferent(event.target.checked)} /> Chỉ hiển thị khác biệt</label></div></div>
    {products.length < 2 ? <p>Chọn ít nhất hai sản phẩm để so sánh. <Link to="/products">Xem sản phẩm</Link></p> : null}
    {products.length >= 2 ? <div className="comparison-page__scroll"><div className="comparison-page__table" style={{ '--comparison-columns': products.length } as React.CSSProperties}>
      <div className="comparison-page__columns">{products.map((product) => <article key={product.id}>
        <ComparisonProductPicker label="Thay sản phẩm" value={product} options={options} loading={isLoading} error={errorMessage} onRetry={retry} onSelect={(next) => comparison.load(products.map((current) => current.id === product.id ? next.id : current.id))} />
        <button type="button" onClick={() => comparison.remove(product.id)} aria-label={`Bỏ ${product.name}`}>×</button>
        {product.images[0] ? <img src={product.images[0].imageUrl} alt={product.images[0].altText || product.name} /> : null}
        <h2>{product.name}</h2><strong>{product.saleType === 'REQUEST_QUOTE' ? 'Liên hệ báo giá' : formatCurrency(product.price)}</strong>{product.unit ? <span> / {product.unit}</span> : null}<p><Link to={`/products/${product.id}`}>Xem chi tiết</Link></p>
      </article>)}</div>
      <h2>Thông tin sản phẩm</h2>{rows.map((row) => <div className="comparison-page__row" key={row.label}><h3>{row.label}</h3><div className="comparison-page__columns">{row.values.map((value, index) => <span key={products[index].id}>{value || 'Chưa cập nhật'}</span>)}</div></div>)}
    </div></div> : null}
    {products.length > 0 && products.length < MAX_COMPARISON_PRODUCTS ? <div className="comparison-page__add"><ComparisonProductPicker label="Thêm sản phẩm" options={options} loading={isLoading} error={errorMessage} onRetry={retry} onSelect={(selected) => { const product = options.find((item) => item.id === selected.id); if (product) comparison.toggle(product) }} /></div> : null}
  </main>
}
