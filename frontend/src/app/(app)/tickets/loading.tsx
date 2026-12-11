export default function TicketsLoading() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading tickets">
      <div className="skeleton skeleton-line" style={{ width: "160px", height: "26px" }} />
      <div className="skeleton skeleton-card" />
      <div className="stack">
        {Array.from({ length: 5 }).map((_, index) => (
          <div className="skeleton skeleton-row" key={index} />
        ))}
      </div>
    </div>
  );
}
