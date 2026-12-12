import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { SiteSeo } from '../src/views/components/common/SiteSeo'
vi.mock('../src/controllers/state/NgonNguContext', () => ({ useLanguage: () => ({ language: 'vi' }) }))
vi.mock('../src/controllers/state/useThongTinWebsite', () => ({ useSiteSettings: () => ({ settings: {} }) }))
afterEach(cleanup)
it.each([['/du-an/du-toan', 'Dự toán công trình | CMID'], ['/so-sanh', 'So sánh sản phẩm | CMID']])('sets the correct title for %s', async (route, title) => {
  render(<MemoryRouter initialEntries={[route]}><SiteSeo /></MemoryRouter>)
  await waitFor(() => expect(document.title).toBe(title))
})
