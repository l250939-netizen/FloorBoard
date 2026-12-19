# Classroom bookmarks and optional discovery

Keep the saved HTTPS Classroom resource usable without sign-in. Review the hostname and use the existing confirmed browser handoff. A handoff cannot establish that the user can access a course.

Future discovery would be a separate opt-in. Use a registered desktop OAuth client with authorization code and PKCE in the system browser. Validate state and a short-lived loopback callback. Request only classroom.courses.readonly. Keep tokens in the main process, encrypt refresh tokens with OS-backed storage and exclude credentials from logs and exports.

List the signed-in user's active courses with courses.list. Follow nextPageToken with unchanged filters until exhausted, with cancellation and bounded retries. Let the user choose a course and review its HTTPS alternate link through the existing resource policy before saving. Never launch during discovery or overwrite a bookmark automatically.

On disconnect, request token revocation, erase local tokens and cached course metadata, and report any failed revocation so the user can remove access in account settings. Preserve bookmarks through denial, network failure, expired consent and disconnect. No OAuth client or live discovery ships in this task.
