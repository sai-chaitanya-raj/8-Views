export default function UnauthorizedPage({ onBack }) {
  return (
    <section className="page-section">
      <div className="state-box" role="alert">
        <h2>403 — Unauthorized</h2>
        <p>You do not have permission to access this section.</p>
        <button type="button" className="btn-primary" onClick={onBack}>
          Back to Clients
        </button>
      </div>
    </section>
  );
}
