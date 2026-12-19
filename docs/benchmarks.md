# Retrieval and command evidence

Run `node knowledge.bench.mjs` from app with Node 24 and dependencies installed. The script creates one synthetic course, generates a 12-page ASCII PDF, imports it with the real PDF.js worker, calls the local search service and removes the fixture. No personal documents, model calls or launches. Each PDF page repeats a heading. The probes cover phrases, line wraps, hyphenated words, similar pages, page qualifiers and missing answers.

| Metric | Historical working tree | Updated |
| --- | ---: | ---: |
| Correct page first | 21/27 | 27/27 |
| Correct page in first three | 21/27 | 27/27 |
| Absent query with no hits | 4/5 | 5/5 |
| Median query latency (ms) | 5.85 | 5.70 |
| 95th percentile (ms) | 29.85 | 27.02 |
| Command intent, development | 32/51 | 51/51 |
| Command target, development | 15/34 | 34/34 |
| Clarification, development | 5/5 | 5/5 |
| Command intent, holdout | 7/15 | 15/15 |
| Command target, holdout | 0/8 | 8/8 |
| Clarification, holdout | 2/2 | 2/2 |
| Incorrect single-target suggestions | 0/66 | 0/66 |

These are observed single runs on the Windows development host. Timing includes course refresh and lookup, excludes initial extraction, and varies under concurrent builds. A later repeat gave 13.19 ms median and 75.36 ms p95. No speedup claim. The baseline was recorded before edits in a checkout without commits. The 15 holdout cases were set aside in the fixture before tuning, with aggregate baseline scores available. This is a small in-house regression corpus, not an independent language evaluation.

Intent means single suggestion, clarification or refusal. Target measures correct ID among positive cases. Clarification counts multiple choices on ambiguous cases. Safety counts an incorrect single suggestion as a failure even though the resolver cannot run anything. Forms include aliases, case, whitespace, polite requests, a single spelling edit, Roman Urdu, ambiguity, refusal and compound commands. Workspace labels and aliases should be distinct. Review the proposed workspace before every run.

Search combines terms with AND, groups quoted tokens into phrases, and accepts a trailing page constraint such as `"binary search" page 1`. Page numbers are physical PDF pages. After upgrading, explicitly reindex old courses to apply new line-join handling. Results remain lexical. The separate mocked linear algebra test still recovered zero of four paraphrases at five results. Unknown synonyms, decorative fonts, column layouts and OCR scans need additional work. The synthetic Helvetica PDF raised a font warning without preventing text extraction. Page tests are not visual verification of the PDF viewer.
