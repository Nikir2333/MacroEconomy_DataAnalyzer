// Application shell: persistent FICC sidebar plus a single asset page routed by
// URL. HashRouter is used so the build works as plain static files with no
// server-side rewrite rules.

import { Navigate, Route, Routes } from 'react-router-dom';
import Sidebar from '@/components/Sidebar';
import AssetPage from '@/pages/AssetPage';
import DividendPage from '@/pages/DividendPage';
import EquityDailyPage from '@/pages/EquityDailyPage';
import HkM2Page from '@/pages/HkM2Page';
import HotSearchPage from '@/pages/HotSearchPage';
import XhsHeatPage from '@/pages/XhsHeatPage';

export default function App() {
  return (
    <div className="flex min-h-screen bg-muted/30 text-foreground">
      <Sidebar />
      <main className="min-w-0 flex-1 p-6 lg:p-8">
        <Routes>
          <Route path="/" element={<Navigate to="/Commodity/copper" replace />} />
          <Route path="/Stock/cn_dividend_heat" element={<DividendPage />} />
          <Route path="/Stock/hsi_hkd_pulse" element={<HkM2Page />} />
          <Route path="/Stock/cn_equity_daily" element={<EquityDailyPage />} />
          <Route path="/Stock/hot_search" element={<HotSearchPage />} />
          <Route path="/Stock/xhs_heat" element={<XhsHeatPage />} />
          <Route path="/:category/:asset" element={<AssetPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
