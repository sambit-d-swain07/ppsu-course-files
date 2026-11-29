export default function PageSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div className="py-3">
      <div className="placeholder-glow mb-4">
        <span className="placeholder col-4 rounded" style={{ height: 28 }} />
        <div className="mt-2">
          <span className="placeholder col-6 rounded" style={{ height: 14 }} />
        </div>
      </div>
      <div className="row g-3">
        {Array.from({ length: cards }).map((_, i) => (
          <div className="col-12 col-md-4" key={i}>
            <div className="card border-0 shadow-sm p-3 placeholder-glow">
              <span className="placeholder col-7 rounded mb-2" style={{ height: 18 }} />
              <span className="placeholder col-10 rounded mb-2" style={{ height: 12 }} />
              <span className="placeholder col-5 rounded" style={{ height: 12 }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
