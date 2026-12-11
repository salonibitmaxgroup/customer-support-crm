export default function TicketDetailLoading() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading ticket">
      <div className="skeleton skeleton-line" style={{ width: "120px" }} />
      <div className="skeleton skeleton-line" style={{ width: "60%", height: "28px" }} />
      <div className="detail-layout">
        <div className="stack">
          <div className="skeleton skeleton-card" style={{ height: "180px" }} />
          <div className="skeleton skeleton-card" style={{ height: "260px" }} />
        </div>
        <div className="stack">
          <div className="skeleton skeleton-card" style={{ height: "240px" }} />
        </div>
      </div>
    </div>
  );
}
