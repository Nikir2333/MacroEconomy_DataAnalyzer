// Application shell: persistent FICC sidebar plus a single asset page routed by
// URL. HashRouter is used so the build works as plain static files with no
// server-side rewrite rules.

import { Navigate, Route, Routes } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import AssetPage from './pages/AssetPage';

export default function App() {
  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        <Routes>
          <Route path="/" element={<Navigate to="/Commodity/copper" replace />} />
          <Route path="/:category/:asset" element={<AssetPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
