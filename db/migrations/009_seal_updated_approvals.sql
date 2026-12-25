-- Apply after 008. A changed decision must seal the revision just like a new approval.
BEGIN;
CREATE TRIGGER on_approval_update AFTER UPDATE OF decision ON verifications
    FOR EACH ROW EXECUTE FUNCTION seal_approval();
COMMIT;
