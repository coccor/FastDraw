# Data model from SQL

## Request

Draw the data model in db/schema.sql.

## Questions

1. How is a learner connected to a course?
   Answer: learner to squad_members to a squad, the squad to its cohort, the cohort to its track, and track_courses from the track to the course.
2. What does a submission belong to?
   Answer: a squad and a module (submissions are made by the squad, not by one learner).
3. What connects mentors to learners?
   Answer: pairings, which link a mentor to a squad; the squad's members are the learners.
4. Which tables point to squads?
   Answer: squad_members, submissions and pairings.
