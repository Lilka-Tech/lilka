use crate::runner::BatchResult;
use std::fs;
use std::path::Path;

fn xml_escape(value: &str) -> String {
    value
        .chars()
        .filter(|character| matches!(character, '\t' | '\n' | '\r' | '\u{20}'..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..='\u{10ffff}'))
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(test)]
mod tests {
    use super::xml_escape;

    #[test]
    fn failure_output_excludes_xml_control_characters_but_preserves_diagnostics() {
        assert_eq!(
            xml_escape("\0error:\u{1b}[31m <bad> & 'input'\u{ffff}\n\tç 😀"),
            "error:[31m &lt;bad&gt; &amp; &apos;input&apos;\n\tç 😀"
        );
    }

    #[test]
    fn attributes_cannot_inject_xml_elements() {
        assert_eq!(
            xml_escape("tool\"/><failure>"),
            "tool&quot;/&gt;&lt;failure&gt;"
        );
    }
}

pub fn write_junit(path: &Path, results: &[BatchResult]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("failed to create {}: {error}", parent.display()))?;
    }

    let mut suites = String::new();
    for result in results {
        let failures = if result.exit_code == 0 { 0 } else { 1 };
        let errors = 0;
        let seconds = result.duration_ms as f64 / 1000.0;
        suites.push_str(&format!(
            "  <testsuite name=\"{}\" tests=\"1\" failures=\"{failures}\" errors=\"{errors}\" skipped=\"0\" time=\"{seconds:.3}\">\n",
            xml_escape(&result.batch.id)
        ));
        suites.push_str(&format!(
            "    <testcase name=\"{}\" classname=\"{}\" time=\"{seconds:.3}\"",
            xml_escape(&result.batch.id),
            xml_escape(&result.batch.tier)
        ));
        if result.exit_code == 0 {
            suites.push_str("/>\n");
        } else {
            suites.push_str(">\n");
            suites.push_str(&format!(
                "      <failure message=\"exit code {}\">{}</failure>\n",
                result.exit_code,
                xml_escape(&result.output)
            ));
            suites.push_str("    </testcase>\n");
        }
        suites.push_str("  </testsuite>\n");
    }

    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<testsuites>\n{suites}</testsuites>\n"
    );
    fs::write(path, document)
        .map_err(|error| format!("failed to write {}: {error}", path.display()))
}
