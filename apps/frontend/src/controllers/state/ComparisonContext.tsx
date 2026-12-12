import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { getComparison } from '../../services/comparison.service'
import type { Product } from '../../models/product'
import { useLocation } from 'react-router-dom'
import { ComparisonContext, MAX_COMPARISON_PRODUCTS, type ComparisonProduct } from './comparison-context'

const STORAGE_KEY = 'cmid-comparison-v1'

function readSelection(): { ids: number[]; truncated: boolean } {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    const valid = Array.isArray(value) ? [...new Set(value.filter((id): id is number => Number.isInteger(id) && id > 0 && id <= 2147483647))] : []
    return { ids: valid.slice(0, MAX_COMPARISON_PRODUCTS), truncated: valid.length > MAX_COMPARISON_PRODUCTS }
  } catch { return { ids: [], truncated: false } }
}

export function ComparisonProvider({ children }: { children: ReactNode }) {
  const [initialSelection] = useState(readSelection)
  const [ids, setIds] = useState<number[]>(initialSelection.ids)
  const [products, setProducts] = useState<ComparisonProduct[]>([])
  const [message, setMessage] = useState(initialSelection.truncated ? 'Danh sách cũ đã được rút còn 3 sản phẩm theo giới hạn mới.' : '')
  const [refreshKey, setRefreshKey] = useState(0)
  const { pathname } = useLocation()
  useEffect(() => {
    const refresh = () => setRefreshKey((current) => current + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  const load = useCallback((next: number[]) => {
    const valid = [...new Set(next.filter((id) => Number.isInteger(id) && id > 0 && id <= 2147483647))]
    if (valid.length > MAX_COMPARISON_PRODUCTS) { setMessage('Bạn chỉ có thể chọn tối đa 3 sản phẩm.'); return }
    if (!valid.length) return
    void getComparison(valid).then((result) => {
      setProducts(result.products)
      setIds(result.products.map((product) => product.id))
      setMessage(result.removedIds.length ? 'Một số sản phẩm không còn được phép so sánh.' : '')
    }, () => setMessage('Liên kết so sánh không hợp lệ hoặc không thể tải.'))
  }, [])
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ids)) } catch { /* storage may be disabled */ }
    if (!ids.length) return
    let active = true
    void getComparison(ids).then((result) => {
      if (!active) return
      setProducts(result.products)
      if (!result.removedIds.length) setMessage((current) => [
        'Không thể cập nhật danh sách so sánh. Vui lòng thử lại.',
        'Đang cập nhật danh sách so sánh. Vui lòng thử lại.',
      ].includes(current) ? '' : current)
      if (result.removedIds.length) {
        setMessage('Một số sản phẩm không còn được phép so sánh và đã được loại khỏi danh sách.')
        setIds(result.products.map((product) => product.id))
      }
    }, () => { if (active) setMessage('Không thể cập nhật danh sách so sánh. Vui lòng thử lại.') })
    return () => { active = false }
  }, [ids, pathname, refreshKey])
  const toggle = (product: Product) => {
    if (ids.includes(product.id)) { setIds(ids.filter((id) => id !== product.id)); setProducts(products.filter((item) => item.id !== product.id)); return }
    if (!product.category || product.isComparable === false || !['ACTIVE', 'OUT_OF_STOCK'].includes(product.status)) { setMessage('Sản phẩm này không thể so sánh.'); return }
    if (ids.length >= MAX_COMPARISON_PRODUCTS) { setMessage('Bạn chỉ có thể chọn tối đa 3 sản phẩm.'); return }
    if (ids.length && products.length !== ids.length) { setMessage('Đang cập nhật danh sách so sánh. Vui lòng thử lại.'); return }
    setMessage(''); setIds([...ids, product.id])
  }
  const remove = (id: number) => { setIds((current) => current.filter((item) => item !== id)); setProducts((current) => current.filter((item) => item.id !== id)) }
  const clear = () => { setIds([]); setProducts([]); setMessage('') }
  const retry = () => setRefreshKey((current) => current + 1)
  const dismissMessage = () => setMessage('')
  return <ComparisonContext.Provider value={{ ids, products, message, toggle, remove, clear, load, retry, dismissMessage }}>{children}</ComparisonContext.Provider>
}
