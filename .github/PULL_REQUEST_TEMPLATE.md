## Summary

- What does this PR add or fix?
- Related issue: `Closes #...` / `Refs #...` (if applicable)

## Checklist

- [ ] No new runtime dependencies added (or justified in the description)
- [ ] Unit tests added for new adapters/verifiers, including empty or malformed inputs
- [ ] For new languages: checked `KNOWN_EXTS` (`src/extractor/markdown-extractor.ts`) and updated `src/index.ts` / registry (`src/languages/registry.ts` or `src/lockfiles/registry.ts`)
- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm run build` succeeds
- [ ] `npm test` passes (including 0 false contradictions on valid benchmark reports)
- [ ] If modifying `benchmark/`, updated `benchmark/results.json` (`npm run bench`)

## Notes

<!-- Optional: trade-offs, follow-ups, or dependency justification. -->
