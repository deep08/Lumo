const DOTS = [0, 1, 2];

export default function Loader() {
  return (
    <span className="loader" aria-hidden="true">
      {DOTS.map((dot) => (
        <span key={dot} className="loader-dot" />
      ))}
    </span>
  );
}
