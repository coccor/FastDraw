-- Bootcamp platform. Learners work in squads; a squad belongs to a cohort; a cohort follows one track of courses.

create table learners (
  id          bigint generated always as identity primary key,
  email       text not null unique,
  full_name   text not null
);

create table tracks (
  id          bigint generated always as identity primary key,
  name        text not null
);

create table courses (
  id          bigint generated always as identity primary key,
  slug        text not null unique,
  title       text not null
);

create table track_courses (
  track_id    bigint not null references tracks(id),
  course_id   bigint not null references courses(id),
  position    int not null,
  primary key (track_id, course_id)
);

create table cohorts (
  id          bigint generated always as identity primary key,
  track_id    bigint not null references tracks(id),
  starts_on   date not null
);

create table squads (
  id          bigint generated always as identity primary key,
  cohort_id   bigint not null references cohorts(id),
  name        text not null
);

create table squad_members (
  squad_id    bigint not null references squads(id),
  learner_id  bigint not null references learners(id),
  primary key (squad_id, learner_id)
);

create table modules (
  id          bigint generated always as identity primary key,
  course_id   bigint not null references courses(id),
  title       text not null,
  position    int not null
);

create table submissions (
  id            bigint generated always as identity primary key,
  squad_id      bigint not null references squads(id),
  module_id     bigint not null references modules(id),
  url           text not null,
  grade         int check (grade between 0 and 100),
  submitted_at  timestamptz not null default now()
);

create table mentors (
  id          bigint generated always as identity primary key,
  full_name   text not null
);

create table pairings (
  mentor_id   bigint not null references mentors(id),
  squad_id    bigint not null references squads(id),
  primary key (mentor_id, squad_id)
);
