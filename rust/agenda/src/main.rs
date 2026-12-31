//! Streaming preflight for the GiST migration. Input is the sorted, de-identified
//! COPY stream from preflight.sql. Keep only one provider's current frontier.
use std::io::{self, BufRead, Read};
use std::process::ExitCode;

#[derive(Default)]
struct Summary {
    rows: u64,
    invalid_windows: u64,
    overlaps: u64,
    broken_links: u64,
}

fn audit(mut input: impl BufRead) -> Result<Summary, u64> {
    let mut counts = Summary::default();
    let mut last = None;
    let mut latest_end = i64::MIN;
    let mut buffer = String::with_capacity(160);
    loop {
        buffer.clear();
        let line = counts.rows + 1;
        let size = input
            .by_ref()
            .take(160)
            .read_line(&mut buffer)
            .map_err(|_| line)?;
        if size == 0 {
            break;
        }
        if !buffer.ends_with('\n') {
            return Err(line);
        }
        let mut fields = buffer.trim_end_matches(['\r', '\n']).split('\t');
        let mut integer = || {
            fields
                .next()
                .and_then(|f| f.parse::<i64>().ok())
                .ok_or(line)
        };
        let group = integer()?;
        let start = integer()?;
        let end = integer()?;
        let active = match fields.next() {
            Some("canceled") => false,
            Some("completed" | "scheduled" | "confirmed" | "no_show" | "rescheduled") => true,
            _ => return Err(line),
        };
        match fields.next() {
            Some("t") => {}
            Some("f") => counts.broken_links += 1,
            _ => return Err(line),
        }
        if fields.next().is_some() || group <= 0 || last.is_some_and(|prev| prev > (group, start)) {
            return Err(line);
        }
        if last.is_none_or(|(id, _)| id != group) {
            latest_end = i64::MIN;
        }
        last = Some((group, start));
        counts.rows += 1;
        if end <= start {
            counts.invalid_windows += 1;
        } else if active {
            if start < latest_end {
                counts.overlaps += 1;
            }
            latest_end = latest_end.max(end);
        }
    }
    Ok(counts)
}

fn main() -> ExitCode {
    match audit(io::stdin().lock()) {
        Ok(Summary {
            rows,
            invalid_windows,
            overlaps,
            broken_links,
        }) => {
            println!(
                "rows={rows} invalid_windows={invalid_windows} overlaps={overlaps} broken_links={broken_links}"
            );
            ExitCode::from(u8::from(
                invalid_windows != 0 || overlaps != 0 || broken_links != 0,
            ))
        }
        Err(line) => {
            eprintln!("invalid or unordered stream at line={line}");
            ExitCode::from(2)
        }
    }
}
