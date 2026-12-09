import type { Strings } from "./i18n";

export default function Methods({ t }: { t: Strings }) {
  return (
    <section className="methods">
      <h1>{t.methods}</h1>
      <div className="mgrid">
        {t.methodsBody.map(([h, p]) => (
          <article key={h} className="card panel">
            <h2>{h}</h2>
            <p>{p}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
