-- Exam packs were dropped from the product; the capability is the planner only.
update notestream.features set label = 'Exam Planner' where key = 'exams';
