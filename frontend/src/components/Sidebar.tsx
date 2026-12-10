// FICC navigation: one top-level group (FICC), four asset categories beneath it,
// and the tracked contracts as second-level links. Stock/Crypto are placeholders.

import { NavLink } from 'react-router-dom';
import { ASSETS, CATEGORY_LABELS, CATEGORY_ORDER } from '../config';

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">FICC</div>
        <div className="brand-text">
          <strong>Positioning Explorer</strong>
          <span>CFTC weekly data</span>
        </div>
      </div>

      <nav className="nav">
        <div className="nav-root">FICC</div>
        {CATEGORY_ORDER.map((category) => {
          const children = ASSETS.filter((asset) => asset.category === category);
          return (
            <div className="nav-group" key={category}>
              <div className="nav-category">
                <span className="nav-caret">▾</span>
                {CATEGORY_LABELS[category]}
                <span className="nav-count">{children.length}</span>
              </div>
              {children.length > 0 ? (
                children.map((asset) => (
                  <NavLink
                    key={asset.key}
                    to={`/${asset.category}/${asset.key}`}
                    className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                  >
                    <span className="nav-dot" />
                    <span className="nav-link-text">
                      <span className="nav-asset">{asset.label}</span>
                      <span className="nav-sub">{asset.sublabel}</span>
                    </span>
                  </NavLink>
                ))
              ) : (
                <div className="nav-empty">No data source yet</div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        Static JSON payloads · no API server
      </div>
    </aside>
  );
}
