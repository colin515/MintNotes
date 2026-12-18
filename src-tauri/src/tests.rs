use super::*;
fn setup() -> (tempfile::TempDir, Store) {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("backups");
    let db = db::open(&tmp.path().join("mintnotes.db")).unwrap();
    (
        tmp,
        Store {
            db,
            dir,
            history: vec![],
            preview: None,
        },
    )
}
fn run(s: &mut Store, v: Value) -> Result<Data> {
    s.change(serde_json::from_value(v)?)
}
fn add(s: &mut Store, section: &str, p: &str) -> String {
    run(s,json!({"kind":"create","title":"Café","section":section,"description_md":"**note**","priority":p})).unwrap().tasks.last().unwrap().id.clone()
}
#[test]
fn migration_constraints_and_undo() {
    let (_tmp, mut s) = setup();
    let id = add(&mut s, "coding", "normal");
    assert_eq!(
        s.db.query_row("PRAGMA foreign_keys", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        s.db.query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "wal"
    );
    assert!(run(&mut s, json!({"kind":"status","id":id,"status":"done"})).is_err());
    assert!(run(&mut s,json!({"kind":"edit","id":id,"schedule":true,"rule":"{\"freq\":\"daily\"}","due":"2026-04-05"})).is_err());
    run(&mut s, json!({"kind":"status","id":id,"status":"merged"})).unwrap();
    assert_eq!(db::search(&s.db, "cafe").unwrap()[0]["scope"], "archive");
    assert!(s.undo().unwrap().tasks[0].active());
}
#[test]
fn chain_cycle_and_cross_section_rollback() {
    let (_tmp, mut s) = setup();
    let a = add(&mut s, "general", "normal");
    let b = add(&mut s, "general", "blocker");
    let c = add(&mut s, "coding", "normal");
    let data = run(&mut s, json!({"kind":"link","id":b,"target":a})).unwrap();
    assert_eq!(data.task(&a).unwrap().priority, "blocker");
    for id in [&a, &c] {
        assert!(run(&mut s, json!({"kind":"link","id":id,"target":b})).is_err());
    }
    assert_eq!(db::load(&s.db).unwrap(), data);
    assert!(run(&mut s, json!({"kind":"status","id":b,"status":"done"})).is_err());
    run(
        &mut s,
        json!({"kind":"priority","id":b,"priority":"important"}),
    )
    .unwrap();
    let result = run(&mut s, json!({"kind":"status","id":a,"status":"done"})).unwrap();
    assert_eq!(result.task(&a).unwrap().priority, "important");
    assert!(result.task(&b).unwrap().depends_on_id.is_none());
    assert_eq!(s.undo().unwrap().task(&b).unwrap().depends_on_id, Some(a));
}
#[test]
fn fts_prefix_and_safe_snippets() {
    let (_tmp, mut s) = setup();
    let id = add(&mut s, "coding", "normal");
    run(
        &mut s,
        json!({"kind":"add_subs","id":id,"titles":["review .java:21 @ivy-lgi"]}),
    )
    .unwrap();
    for term in ["@ivy-lgi", "->", "\"(java)\":21", "*", "+ : ^", "OR NOT"] {
        db::search(&s.db, term).unwrap();
    }
    let matches = db::search(&s.db, "@ivy-lg").unwrap();
    assert_eq!(matches[0]["entity_type"], "subtask");
    assert!(matches[0]["snippet"].as_str().unwrap().contains('\u{1}'));
    run(&mut s, json!({"kind":"trash","id":id})).unwrap();
    assert!(db::search(&s.db, "note").unwrap().is_empty());
    assert_eq!(
        db::search(&s.db, "in:trash note").unwrap()[0]["scope"],
        "trash"
    );
    run(&mut s, json!({"kind":"purge","id":id})).unwrap();
    assert!(db::search(&s.db, "java").unwrap().is_empty());
}
#[test]
fn snapshot_and_undo() {
    let (_tmp, mut s) = setup();
    let id = add(&mut s, "general", "normal");
    run(
        &mut s,
        json!({"kind":"edit","id":id,"schedule":true,"rule":"{\"freq\":\"daily\"}","due":today()}),
    )
    .unwrap();
    let next = (chrono::Local::now().date_naive() + chrono::Days::new(1)).to_string();
    let d = run(
        &mut s,
        json!({"kind":"status","id":id,"status":"done","next_due":next}),
    )
    .unwrap();
    assert_eq!(d.tasks[0].scope(), "upcoming");
    assert_eq!(d.tasks[1].scope(), "recurring_log");
    assert_eq!(s.undo().unwrap().tasks.len(), 1);
}
#[test]
fn daily_rotation_and_import() {
    let (_tmp, mut s) = setup();
    add(&mut s, "coding", "normal");
    for i in 1..=12 {
        backup::daily(&mut s.db, &s.dir, &format!("2026-03-{i:02}")).unwrap();
    }
    assert_eq!(backup::list(&s.dir).unwrap().len(), 10);
    let bytes = std::fs::read(s.dir.join("mintnotes-2026-03-12.json")).unwrap();
    s.preview = Some(serde_json::from_slice(&bytes).unwrap());
    add(&mut s, "general", "normal");
    assert_eq!(s.import(false).unwrap().tasks.len(), 1);
    assert_eq!(backup::list(&s.dir).unwrap().len(), 11);
    assert_eq!(db::search(&s.db, "caf").unwrap().len(), 1);
}

#[test]
fn review_round_import_updates_in_place_and_indexes_code() {
    let (_tmp, mut s) = setup();
    let id = add(&mut s, "coding", "important");
    let mut request = json!({"kind":"review","id":id,"round":1,"reviewer":"@ivy-lgi","summary":"Nice 👍",
 "comments":[{"filePath":"a/Calc.java","fileName":"Calc.java","lineStart":21,"lineEnd":24,"title":"Simplify calculation","body":"Extract variable","reviewer":"@ivy-lgi","diffContext":"int current = 1;","suggestionArrow":"maxWorkingDays","dedupeHash":"same-thread","isOutdated":false,"suggestedChanges":[{"label":"Option A","before":"current","after":"replacement","raw":"current\nreplacement"}]}]});
    let d = run(&mut s, request.clone()).unwrap();
    assert_eq!(d.review_rounds.len(), 1);
    let key = &d.review_comments[0].id;
    for (q, entity) in [
        ("Nice", "review_summary"),
        ("replacement", "review_code"),
        ("maxWorkingDays", "review_comment"),
        ("Calc.java", "review_comment"),
    ] {
        assert_eq!(db::search(&s.db, q).unwrap()[0]["entity_type"], entity);
    }
    request["round"] = json!(2);
    request["summary"] = Value::Null;
    request["comments"][0]["githubStatusHint"] = json!("resolved");
    request["comments"][0]["isOutdated"] = json!(true);
    let d = run(&mut s, request).unwrap();
    assert_eq!(d.review_rounds.len(), 1);
    assert_eq!(d.review_comments.len(), 1);
    assert_eq!(&d.review_comments[0].id, key);
    assert_eq!(d.review_comments[0].is_outdated, 1);
    assert_eq!(d.review_comments[0].status, "resolved");
    assert!(d.review_comments[0].resolved_at.is_some());
}

#[test]
fn failed_import_preserves_prior_records_and_index() {
    let (_tmp, mut s) = setup();
    let a = add(&mut s, "general", "normal");
    let b = add(&mut s, "general", "normal");
    let original = db::load(&s.db).unwrap();
    let mut cycle = original.clone();
    cycle.tasks[0].depends_on_id = Some(b);
    cycle.tasks[1].depends_on_id = Some(a);
    std::fs::create_dir_all(&s.dir).unwrap();
    s.preview = Some(cycle);
    assert!(s.import(false).is_err());
    assert_eq!(db::load(&s.db).unwrap(), original);
    assert_eq!(db::search(&s.db, "cafe").unwrap().len(), 2);
}

#[test]
fn reminder_occurrences_survive_restart_and_undo() {
    let (tmp, mut s) = setup();
    let id = add(&mut s, "coding", "important");
    run(
        &mut s,
        json!({"kind":"edit","id":id,"schedule":true,"due_date":"2026-11-03","due_time":"12:00"}),
    )
    .unwrap();
    run(&mut s,json!({"kind":"create","title":"Daily","section":"general","description_md":"","priority":"normal","due":"2026-11-03","rule":"{\"freq\":\"daily\"}"})).unwrap();
    let check = |s: &mut Store, time: &str| {
        let mut msg = String::new();
        reminders::check(&mut s.db, time.parse().unwrap(), |body, _| {
            msg = body.into();
            Ok(())
        })
        .unwrap();
        msg
    };
    assert_eq!(check(&mut s, "2026-11-03T08:59:00"), "");
    assert!(check(&mut s, "2026-11-03T09:00:00").contains("Daily"));
    assert_eq!(check(&mut s, "2026-11-03T11:44:59"), "");
    assert!(check(&mut s, "2026-11-03T11:45:00").contains("Café"));
    s.db = db::open(&tmp.path().join("mintnotes.db")).unwrap();
    assert_eq!(check(&mut s, "2026-11-04T12:00:00"), "");
    run(
        &mut s,
        json!({"kind":"edit","id":id,"schedule":true,"due_date":"2026-11-04"}),
    )
    .unwrap();
    run(
        &mut s,
        json!({"kind":"setting","key":"notifications","value":false}),
    )
    .unwrap();
    assert_eq!(check(&mut s, "2026-11-05T12:00:00"), "");
    run(
        &mut s,
        json!({"kind":"setting","key":"notifications","value":true}),
    )
    .unwrap();
    assert!(check(&mut s, "2026-11-05T12:00:00").contains("Overdue"));
    s.undo().unwrap();
    assert_eq!(check(&mut s, "2026-11-05T12:00:00"), "");
}

#[test]
fn upgrade_populated_v1_and_restore_old_json() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("old.db");
    let old = Connection::open(&path).unwrap();
    old.execute_batch(include_str!("001.sql")).unwrap();
    old.execute("INSERT INTO tasks(id,section,title,status,status_changed_at,sort_order,created_at,updated_at)
    VALUES(?1,'general','Legacy','open',?2,1,?2,?2)",rusqlite::params![uuid(),now()]).unwrap();
    let mut backup = serde_json::to_value(db::load(&old).unwrap()).unwrap();
    for key in ["due_date", "due_time", "tags", "jira_json"] {
        backup["tasks"][0].as_object_mut().unwrap().remove(key);
    }
    drop(old);
    let db = db::open(&path).unwrap();
    let loaded = db::load(&db).unwrap();
    assert_eq!(loaded, serde_json::from_value(backup).unwrap());
    assert_eq!(db::search(&db, "Legacy").unwrap().len(), 1);
}

#[test]
fn preserves_v1_data_and_makes_one_restorable_backup() -> Result<()> {
    use rusqlite::params;
    let tmp = tempfile::tempdir()?;
    let path = tmp.path().join("mintnotes.db");
    let dir = tmp.path().join("backups");
    let old = Connection::open(&path)?;
    old.execute_batch(include_str!("001.sql"))?;
    let (general, coding, round, stamp) = (uuid(), uuid(), uuid(), now());
    old.execute(
        "UPDATE app_settings SET value = json_quote('light') WHERE key = 'theme'",
        [],
    )?;
    old.execute(
        r#"INSERT INTO tasks(id,section,title,description_md,status,status_changed_at,sort_order,created_at,updated_at,recur_rule_json,next_due)
           VALUES(?1,'general','Weekly notes','**Café**','open',?2,1,?2,?2,'{"freq":"daily"}','2026-05-01')"#,
        params![general, stamp],
    )?;
    old.execute(
        "INSERT INTO tasks(id,section,title,status,status_changed_at,sort_order,created_at,updated_at,repo)
         VALUES(?1,'coding','Review changes','in_pr_review',?2,2,?2,?2,'owner/repo')",
        params![coding, stamp],
    )?;
    old.execute(
        "INSERT INTO subtasks(id,task_id,title,sort_order,created_at,updated_at)
         VALUES(?1,?2,'Check notes',1,?3,?3)",
        params![uuid(), general, stamp],
    )?;
    old.execute(
        "INSERT INTO review_rounds VALUES(?1,?2,1,'Alex','Review summary',?3)",
        params![round, coding, stamp],
    )?;
    old.execute(
        "INSERT INTO review_comments(id,round_id,task_id,title,body,dedupe_hash,created_at,updated_at)
         VALUES(?1,?2,?3,'Tests','Add a regression test','abc',?4,?4)",
        params![uuid(), round, coding, stamp],
    )?;
    let before = db::load(&old)?;
    drop(old);
    for _ in 0..2 {
        let upgraded = db::open(&path)?;
        assert_eq!(db::load(&upgraded)?, before);
        let files = backup::list(&dir)?;
        assert_eq!(files.len(), 1);
        let name = files[0]["name"].as_str().unwrap();
        assert!(name.starts_with("mintnotes-pre-upgrade-v1-"));
        let copy: Data = serde_json::from_slice(&std::fs::read(dir.join(name))?)?;
        copy.validate()?;
        assert_eq!(copy, before);
    }
    Ok(())
}

#[test]
fn failed_upgrade_backup_leaves_v1_database_intact() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let path = tmp.path().join("mintnotes.db");
    let old = Connection::open(&path)?;
    old.execute_batch(include_str!("001.sql"))?;
    old.execute(
        "INSERT INTO tasks(id,section,title,status,status_changed_at,sort_order,created_at,updated_at)
         VALUES(?1,'general','Keep me','open',?2,1,?2,?2)",
        rusqlite::params![uuid(),now()],
    )?;
    let before = db::load(&old)?;
    drop(old);
    std::fs::write(tmp.path().join("backups"), b"blocking file")?;
    assert!(db::open(&path).is_err());
    let db = Connection::open(&path)?;
    assert_eq!(
        db.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))?,
        1
    );
    assert_eq!(db::load(&db)?, before);
    Ok(())
}

#[test]
fn folded_search_filters_and_typos() {
    let (_tmp, mut s) = setup();
    let id = add(&mut s, "general", "important");
    run(&mut s,json!({"kind":"edit","id":id,"title":"Änderung Größe Straße","tags":"Büro, Köln","due_date":today(),"schedule":true})).unwrap();
    for q in [
        "aenderung",
        "groesse",
        "straße",
        "strasse",
        "BUERO",
        "koeln",
        "nderu",
        "strase",
        "aenderugn",
        "in:general prio:high due:today status:open",
        "due:today strasse",
    ] {
        assert!(!db::search(&s.db, q).unwrap().is_empty(), "{q}");
    }
    for q in [
        "in:archive",
        "in:coding",
        "has:comment",
        "has:subtask",
        "is:recurring",
        "prio:blocker",
    ] {
        assert!(db::search(&s.db, q).unwrap().is_empty(), "{q}");
    }
    run(&mut s, json!({"kind":"status","id":id,"status":"done"})).unwrap();
    assert!(
        db::search(&s.db, "in:archive groesse").unwrap()[0]["snippet"]
            .as_str()
            .unwrap()
            .contains("Größe")
    );

    let ticket = add(&mut s, "coding", "normal");
    assert!(!db::search(&s.db, "in:coding status:open")
        .unwrap()
        .is_empty());
    assert!(db::search(&s.db, "status:working").unwrap().is_empty());
    run(
        &mut s,
        json!({"kind":"status","id":ticket,"status":"in_progress"}),
    )
    .unwrap();
    assert!(db::search(&s.db, "in:coding status:open")
        .unwrap()
        .is_empty());
    assert!(!db::search(&s.db, "status:working").unwrap().is_empty());
}

#[test]
fn jira_import_is_atomic_nested_searchable_and_undoable() {
    let (_tmp, mut s) = setup();
    let start = add(&mut s, "general", "normal");
    let mut action = json!({"kind":"create","section":"general","title":"Story","description_md":"Spec","priority":"important","attach":start,
    "jira":{"metadata":{"key":"DEV-20","priority":"High","type":"Story","status":"In progress","assignee":"Lena","sprint":"Winter","labels":"demo","criteria":"validation","linked":"DEV-99","completion":"","children":"","extra":"",
    "attachments":[{"name":"Titlis","date":"Nov. 03, 2026","author":"Ada"}],
    "comments":[{"author":"Lukas Giger","date":"vor 2 Monaten","body":"Tested on commit 568ec8f"}]},
    "status":"in_progress","steps":[{"origin":"Description","title":"Dialog","parent":null,"priority":"important","status":"open"},{"origin":"Description","title":"Capacity","parent":7,"priority":"important","status":"open"}]}});
    assert!(run(&mut s, action.clone()).is_err());
    assert!(db::search(&s.db, "Titlis").unwrap().is_empty());
    action["jira"]["steps"][1]["parent"] = json!(0);
    let d = run(&mut s, action).unwrap();
    assert_eq!(d.subtasks[1].parent_id.as_ref(), Some(&d.subtasks[0].id));
    assert_eq!(d.tasks[1].depends_on_id.as_ref(), Some(&start));
    assert_eq!(d.tasks[0].priority, "important");
    assert_eq!(db::load(&s.db).unwrap(), d);
    for (q, kind) in [
        ("DEV-99", "jira"),
        ("Titlis", "attachment"),
        ("has:comment 568ec8f", "jira_comment"),
        ("Lukas Giger", "jira_comment"),
        ("has:subtask Capacity", "subtask"),
    ] {
        assert_eq!(db::search(&s.db, q).unwrap()[0]["entity_type"], kind);
    }
    run(
        &mut s,
        json!({"kind":"sub","id":d.tasks[1].id,"sub":d.subtasks[0].id,"remove":true}),
    )
    .unwrap();
    assert!(db::load(&s.db).unwrap().subtasks[0].parent_id.is_none());
    assert_eq!(s.undo().unwrap(), d);
    assert_eq!(s.undo().unwrap().tasks.len(), 1);
    assert!(db::search(&s.db, "Titlis").unwrap().is_empty());
}

#[test]
fn reminders_batch_missed_items_and_retry_failed_submissions() {
    let (_tmp, mut s) = setup();
    for (key, value) in [
        ("lead", json!(60)),
        ("digest", json!("10:30")),
        ("toasts", json!(false)),
    ] {
        run(&mut s, json!({"kind":"setting","key":key,"value":value})).unwrap();
    }
    for (name, time) in [
        ("Timed", Some("11:30")),
        ("Untimed", None),
        ("Completed", None),
        ("Trashed", None),
    ] {
        let d=run(&mut s,json!({"kind":"create","section":"general","priority":"normal","title":name,"description_md":"","due_date":"2026-12-14","due_time":time})).unwrap();
        let id = &d.tasks.last().unwrap().id;
        if name == "Completed" {
            run(&mut s, json!({"kind":"status","id":id,"status":"done"})).unwrap();
        }
        if name == "Trashed" {
            run(&mut s, json!({"kind":"trash","id":id})).unwrap();
        }
    }
    reminders::check(&mut s.db, "2026-12-14T10:29:59".parse().unwrap(), |_, _| {
        panic!("too early")
    })
    .unwrap();
    let at = "2026-12-14T10:30:00".parse().unwrap();
    assert!(reminders::check(&mut s.db, at, |_, _| anyhow::bail!("offline")).is_err());
    let mut count = 0;
    reminders::check(&mut s.db, at, |body, toasts| {
        count += 1;
        assert!(!toasts);
        assert!(body.contains("Timed") && body.contains("Untimed"));
        assert_eq!(body.lines().count(), 2);
        Ok(())
    })
    .unwrap();
    assert_eq!(count, 1);
    reminders::check(&mut s.db, at, |_, _| panic!("duplicate")).unwrap();
}

#[test]
fn upgrade_v1_1_schema_preserves_data_and_writes_private_backup() -> Result<()> {
    use rusqlite::params;
    let tmp = tempfile::tempdir()?;
    let path = tmp.path().join("mintnotes.db");
    let dir = tmp.path().join("backups");
    let old = Connection::open(&path)?;
    for sql in [
        include_str!("001.sql"),
        include_str!("002.sql"),
        include_str!("003.sql"),
        include_str!("004.sql"),
    ] {
        old.execute_batch(sql)?;
    }
    let (general, coding, round, comment, sub) = (uuid(), uuid(), uuid(), uuid(), uuid());
    let stamp = now();
    old.execute(
        "UPDATE app_settings SET value=json_quote('system') WHERE key='theme'",
        [],
    )?;
    old.execute("INSERT INTO tasks(id,section,title,description_md,status,status_changed_at,sort_order,created_at,updated_at,due_date,due_time)
        VALUES(?1,'general','Team notes','Notes before upgrade','open',?2,1,?2,?2,'2026-12-01','13:45')", params![general,stamp])?;
    old.execute("INSERT INTO tasks(id,section,title,description_md,status,status_changed_at,sort_order,created_at,updated_at,jira_json)
        VALUES(?1,'coding','Sprint','Release checklist','ready_for_merge',?2,2,?2,?2,?3)", params![coding,stamp,json!({
        "key":"XIVY-12345","priority":"High","status":"Review","type":"Story","assignee":"Ada","sprint":"Winter",
        "labels":"sprint","criteria":"Checks pass","linked":"","completion":"","children":"","extra":"",
        "attachments":[],"comments":[]
    }).to_string()])?;
    old.execute(
        "INSERT INTO subtasks(id,task_id,title,sort_order,created_at,updated_at)
        VALUES(?1,?2,'Follow up',1,?3,?3)",
        params![sub, general, stamp],
    )?;
    old.execute(
        "INSERT INTO review_rounds VALUES(?1,?2,1,'Lukas','Feedback',?3)",
        params![round, coding, stamp],
    )?;
    old.execute("INSERT INTO review_comments(id,round_id,task_id,title,body,dedupe_hash,created_at,updated_at)
        VALUES(?1,?2,?3,'Validation','Tested on commit 568ec8f','migration-hash',?4,?4)",params![comment,round,coding,stamp])?;
    let before = db::load(&old)?;
    drop(old);
    std::fs::write(&dir, b"a file blocks the backup directory")?;
    assert!(db::open(&path).is_err());
    let unchanged = Connection::open(&path)?;
    assert_eq!(
        unchanged.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))?,
        4
    );
    assert_eq!(db::load(&unchanged)?, before);
    drop(unchanged);
    std::fs::remove_file(&dir)?;
    for _ in 0..2 {
        let migrated = db::open(&path)?;
        assert_eq!(
            migrated.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))?,
            5
        );
        let mut expected = before.clone();
        expected.task_mut(&coding)?.ticket_key = Some("XIVY-12345".into());
        assert_eq!(db::load(&migrated)?, expected);
        let files = backup::list(&dir)?;
        assert_eq!(files.len(), 1);
        let name = files[0]["name"].as_str().unwrap();
        assert!(name.starts_with("mintnotes-pre-upgrade-v4-"));
        let file = dir.join(name);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                std::fs::metadata(&file)?.permissions().mode() & 0o777,
                0o600
            );
        }
        assert_eq!(
            serde_json::from_slice::<Data>(&std::fs::read(file)?)?,
            before
        );
        assert!(!db::search(&migrated, "XIVY-12345")?.is_empty());
    }
    Ok(())
}

#[test]
fn ready_for_merge_rounds_updates_and_tips_are_idempotent() -> Result<()> {
    let (_tmp, mut store) = setup();
    let id = add(&mut store, "coding", "normal");
    let other = add(&mut store, "coding", "normal");
    run(
        &mut store,
        json!({"kind":"status","id":id,"status":"ready_for_merge"}),
    )?;
    let thread = json!({
        "filePath":"SprintDialog.xhtml","fileName":"SprintDialog.xhtml","lineStart":42,
        "reviewer":"Lukas Giger","title":"Validation","body":"Please add acceptance criteria in the future.",
        "diffContext":"","suggestedChanges":[],"isOutdated":false,"dedupeHash":"stable-review",
        "externalId":"https://github.com/colin515/MintNotes/pull/8#discussion_r3","date":"2026-11-03"
    });
    let action = json!({"kind":"review","id":id,"round":1,"pr_url":"https://github.com/colin515/MintNotes/pull/8","comments":[thread]});
    let first = run(&mut store, action.clone())?;
    assert_eq!(first.task(&id)?.late_comments, 1);
    let mut again = action.clone();
    again["round"] = json!(2);
    let data = run(&mut store, again)?;
    assert_eq!(data.review_comments.len(), 1);
    assert_eq!(data.review_rounds.len(), 1);
    assert_eq!(data.task(&id)?.status, "ready_for_merge");
    assert_eq!(data.task(&id)?.late_comments, 1);
    let comment = data.review_comments[0].id.clone();
    run(
        &mut store,
        json!({"kind":"comment","id":id,"comment":comment,"status":"resolved"}),
    )?;
    assert_eq!(db::load(&store.db)?.review_comments[0].status, "resolved");
    run(
        &mut store,
        json!({"kind":"comment","id":id,"comment":comment,"status":"open"}),
    )?;
    let tip = json!({"kind":"tip_save","tip":{"title":"Acceptance criteria","body":"Please add acceptance criteria in the future.",
        "category":"Workflow","tip_date":"2026-11-03","source_task_id":id,"source_comment_hash":"stable-review","source_type":"pr",
        "dedupe_hash":"stable-tip","source_key":"first-observation"}});
    run(&mut store, tip.clone())?;
    let repeat = run(&mut store, tip.clone())?;
    assert_eq!(repeat.tips[0].seen_count, 1);
    assert_eq!(
        repeat.tips[0].source_comment_id.as_deref(),
        Some(comment.as_str())
    );
    let mut next = tip;
    next["tip"]["source_task_id"] = json!(other);
    next["tip"]["source_comment_hash"] = Value::Null;
    next["tip"]["source_key"] = json!("different-pr");
    let repeat = run(&mut store, next.clone())?;
    assert_eq!(repeat.tips.len(), 1);
    assert_eq!(repeat.tips[0].seen_count, 2);
    assert_eq!(run(&mut store, next)?.tips[0].seen_count, 2);
    assert_eq!(
        db::search(&store.db, "in:tips acceptance")?[0]["entity_type"],
        "tip"
    );
    let mut updated = action;
    updated["comments"][0]["body"] = json!("Edited acceptance criteria");
    updated["comments"][0]["updateId"] = json!(comment);
    updated["comments"][0]["dedupeHash"] = json!("updated-review");
    let data = run(&mut store, updated)?;
    assert_eq!(data.review_comments.len(), 1);
    assert_eq!(data.review_comments[0].body, "Edited acceptance criteria");
    let moved = run(
        &mut store,
        json!({"kind":"status","id":id,"status":"in_progress","note":""}),
    )?;
    assert!(moved.task(&id)?.status_note.is_none());
    assert_eq!(moved.task(&id)?.late_comments, 0);
    Ok(())
}

#[test]
fn note_trash_retention_restores_and_purges_local_images() -> Result<()> {
    let (tmp, mut store) = setup();
    let task = add(&mut store, "general", "normal");
    let added = run(
        &mut store,
        json!({"kind":"image_add","id":task,
        "mime":"image/png","data_base64":"iVBORw0KGgo="}),
    )?;
    let image = added.local_images[0].id.clone();
    let path = tmp.path().join("attachments").join(&image);
    assert!(path.is_file());
    assert!(run(
        &mut store,
        json!({"kind":"image_add","id":task,"mime":"image/png","data_base64":"bm90LXBuZw=="})
    )
    .is_err());
    let trash = run(&mut store, json!({"kind":"note_trash","id":task}))?;
    let note = trash.trashed_notes[0].id.clone();
    assert!(trash.task(&task)?.description_md.is_empty());
    assert_eq!(
        trash.local_images[0].note_id.as_deref(),
        Some(note.as_str())
    );
    assert!(path.is_file());
    assert!(!db::search(&store.db, "in:trash note")?.is_empty());
    let restored = run(&mut store, json!({"kind":"note_restore","id":note}))?;
    assert!(restored.trashed_notes.is_empty());
    assert_eq!(restored.task(&task)?.description_md, "**note**");
    assert!(restored.local_images[0].note_id.is_none());
    assert!(store.undo()?.local_images[0].note_id.is_some());
    let fresh = db::load(&store.db)?;
    let mut expired = fresh.clone();
    workspace::purge(&mut expired, false)?;
    assert_eq!(fresh, expired);
    expired.trashed_notes[0].deleted_at =
        (chrono::Utc::now() - chrono::Duration::days(31)).to_rfc3339();
    workspace::purge(&mut expired, false)?;
    assert!(expired.trashed_notes.is_empty() && expired.local_images.is_empty());
    assert!(expired.task(&task)?.active());
    store.sync_images(&fresh, &expired);
    assert!(!path.exists());
    Ok(())
}
