import type { Jira } from "../../lib/jira";
import { Paperclip } from "lucide-react";
export function JiraDetails({ id, raw }: { id: string; raw: string }) {
  const jira: Jira = JSON.parse(raw);
  return (
    <section className="stack">
      <div className="stack tight" data-entity={"jira-" + id}>
        <h3>Jira {jira.key}</h3>
        <div className="row wrap">
          {[
            jira.type,
            jira.priority,
            jira.status,
            jira.assignee,
            jira.reporter,
            jira.fix_version,
            jira.sprint,
            jira.labels,
            jira.completion,
          ]
            .filter(Boolean)
            .map((v, i) => (
              <span key={i} className="badge">
                {v}
              </span>
            ))}
        </div>
        {[
          ["Acceptance criteria", jira.criteria],
          ["Linked items", jira.linked],
          ["Jira sub-tasks", jira.children],
          ["Other pasted text", jira.extra],
        ].map(
          ([label, value]) =>
            value && (
              <div key={label}>
                <strong>{label}</strong>
                <p className="preserve">{value}</p>
              </div>
            ),
        )}
      </div>
      {jira.attachments.map((a, i) => (
        <div className="row" key={i} data-entity={"attachment-" + id + "-" + i}>
          <Paperclip />
          <span className="grow">{a.name}</span>
          <small>
            {a.author} {a.date}
          </small>
        </div>
      ))}
      {jira.comments.map((c, i) => (
        <article
          tabIndex={0}
          className="panel stack tight"
          key={i}
          data-entity={"comment-" + id + "-" + i}
        >
          <div className="row">
            <strong>{c.author || "Jira comment"}</strong>
            <small>{c.date}</small>
          </div>
          <p className="preserve">{c.body}</p>
        </article>
      ))}
    </section>
  );
}
