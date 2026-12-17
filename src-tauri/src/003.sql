-- Only replace the derived index. db::open repopulates it in this transaction.
-- Retain umlauts in the vocabulary so that ä and ae can be matched explicitly.
DROP TABLE search_index;
CREATE VIRTUAL TABLE search_index USING fts5(
 task_id UNINDEXED, entity_type UNINDEXED, entity_id UNINDEXED,
 scope UNINDEXED, reviewer UNINDEXED, label UNINDEXED,
 content, tokenize='unicode61 remove_diacritics 0', prefix='2 3 4'
);
CREATE VIRTUAL TABLE search_terms USING fts5vocab(search_index, 'row');
PRAGMA user_version=3;
