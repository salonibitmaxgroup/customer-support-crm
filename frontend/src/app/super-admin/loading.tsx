export default function SuperAdminLoading() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading platform administration">
      <div className="skeleton skeleton-line" style={{ width: 240, height: 30 }} />
      <div className="stat-grid">
        {Array.from({ length: 4 }).map((_, index) => (
          <div className="skeleton skeleton-card" key={index} />
        ))}
      </div>
      <div className="skeleton skeleton-row" />
      <div className="skeleton skeleton-row" />
      <div className="skeleton skeleton-row" />
    </div>
  );
}