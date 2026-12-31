-- The last round a player taken out of the plan still plays. Empty for active players, and for players
-- taken out before this existed, who play nothing beyond the rounds already completed.
ALTER TABLE "RoundPlanPlayer" ADD COLUMN "leavesAfterRound" INTEGER;
