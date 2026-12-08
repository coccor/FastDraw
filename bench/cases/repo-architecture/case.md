# Architecture of a repository

## Request

Draw the architecture of this repository for the README.

## Questions

1. Which app does lens call?
   Answer: relay (its /api routes).
2. How does work reach darkroom?
   Answer: relay puts jobs on the "develop" pg-boss queue, which lives in Postgres; darkroom takes them from there.
3. Where are the originals and the thumbnails stored?
   Answer: both in Cloudflare R2, in the snapshot-media bucket.
4. How does darkroom record that a thumbnail is ready?
   Answer: it calls relay's /internal/photos/:id/ready endpoint, and relay updates the photos table; darkroom does not write photo rows itself.
