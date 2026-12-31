use std::io::Write;
use std::process::{Command, Stdio};

fn check(text: &str, result: i32, expected: &str) {
    let mut child = Command::new(env!("CARGO_BIN_EXE_cori-agenda"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(text.as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert_eq!(output.status.code(), Some(result));
    let stdout = String::from_utf8(output.stdout).unwrap();
    let stderr = String::from_utf8(output.stderr).unwrap();
    assert!(stdout.contains(expected) || stderr.contains(expected));
    assert!(!stdout.contains("paciente") && !stderr.contains("paciente"));
}

#[test]
fn boundaries_and_cancellations() {
    check(
        "1\t0\t8\tcompleted\tt\n1\t1\t9\tcanceled\tt\n1\t8\t9\tconfirmed\tt\n2\t1\t2\tno_show\tt\n",
        0,
        "rows=4",
    );
}

#[test]
fn detects_nested_overlaps_and_cross_tenant_references() {
    check(
        "1\t0\t8\tconfirmed\tt\n1\t1\t2\tscheduled\tt\n1\t4\t9\trescheduled\tf\n",
        1,
        "overlaps=2 broken_links=1",
    );
}

#[test]
fn rejects_invalid_intervals_and_unknown_status() {
    check("1\t5\t5\tscheduled\tt\n", 1, "invalid_windows=1");
    check("1\t1\t2\tpaciente\tt\n", 2, "line=1");
}

#[test]
fn fails_closed_on_unordered_or_oversized_input() {
    check(
        "1\t5\t6\tscheduled\tt\n1\t0\t9\tcompleted\tt\n",
        2,
        "line=2",
    );
    check(&"paciente".repeat(300), 2, "line=1");
}

#[test]
fn accepts_empty_database() {
    check("", 0, "rows=0");
}
