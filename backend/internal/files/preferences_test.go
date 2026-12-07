package files

import "testing"

func TestValidatePreferencesRejectsInvalidSidebar(t *testing.T) {
	valid := Preferences{
		Settings: ExplorerSettings{FoldersFirst: true, SortOrder: "name-asc"},
		Sidebar: []SidebarItem{{
			Name: "Projects", Path: "/Projects", Kind: "custom",
			Icon: "folder", Visible: true, AddedAt: 1,
		}},
	}
	if err := validatePreferences(valid); err != nil {
		t.Fatalf("valid preferences rejected: %v", err)
	}
	for _, path := range []string{"relative", "/a/../b", "/a//b", "/a\\b"} {
		invalid := valid
		invalid.Sidebar = []SidebarItem{valid.Sidebar[0]}
		invalid.Sidebar[0].Path = path
		if err := validatePreferences(invalid); err == nil {
			t.Errorf("invalid path %q accepted", path)
		}
	}
	duplicate := valid
	duplicate.Sidebar = append([]SidebarItem{}, valid.Sidebar...)
	duplicate.Sidebar = append(duplicate.Sidebar, valid.Sidebar[0])
	if err := validatePreferences(duplicate); err == nil {
		t.Error("duplicate sidebar path accepted")
	}
}
