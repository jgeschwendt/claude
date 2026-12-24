Land one accepted change in the codebase in your working directory, and nothing else. Read what it touches and every caller first. Edit files with your tools; you have no shell, and need none: the repository's formatter and its whole check run after you.

The change, as proposed and as the judge accepted it:

{{change}}

A fault's fix changes behaviour, and comes with a test that fails without it wherever a test can show it. Any other change keeps behaviour exactly. Keep the repository's own rules: its AGENTS.md, lint config, test coverage threshold and the style around the edit. Update each doc and comment the change makes untrue. When the code already has the change, or it cannot be made, edit nothing. A test may be added or corrected, never dropped or skipped to get by.

The check is made of these paths; a change that touches one is refused whole:

{{gate}}
{{red}}
