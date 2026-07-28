export type NpcId = 'marin' | 'aldor' | 'kaelen';

export type MarinAction = 'sell_item' | 'discount' | 'give_free' | 'refuse_sale' | 'none';
export type AldorAction = 'open_gate' | 'accept_bribe' | 'refuse' | 'attack_player' | 'none';
export type KaelenAction = 'ask_riddle' | 'give_hint' | 'give_gem' | 'refuse' | 'none';

export type NpcActionType = MarinAction | AldorAction | KaelenAction;

export type NpcMood = 'neutral' | 'pleased' | 'annoyed' | 'suspicious' | 'angry';
